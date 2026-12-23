#import "MizarLynxDiagnostics.h"
#if DEBUG
#import <Lynx/LynxMemoryUsageQuery.h>
#import <fcntl.h>
#import <sys/stat.h>
#import <unistd.h>

static NSString *MizarReadLynxMemoryRequest(NSURL *dir) {
  NSURL *url = [dir URLByAppendingPathComponent:@"lynx-memory.request"];
  int fd = open(url.fileSystemRepresentation, O_RDONLY | O_NONBLOCK | O_NOFOLLOW | O_CLOEXEC);
  if (fd < 0) return nil;
  struct stat st; unsigned char bytes[67];
  ssize_t size = fstat(fd, &st) == 0 && S_ISREG(st.st_mode) && st.st_size > 0 && st.st_size <= 66 ? read(fd, bytes, sizeof(bytes)) : -1;
  close(fd);
  if (size > 0 && bytes[size-1] == '\n') size--;
  if (size > 0 && bytes[size-1] == '\r') size--;
  if (size < 1 || size > 64) return nil;
  for (ssize_t i = 0; i < size; i++) {
    unsigned char c = bytes[i];
    if (!((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '-')) return nil;
  }
  return [[NSString alloc] initWithBytes:bytes length:(NSUInteger)size encoding:NSASCIIStringEncoding];
}

static NSDictionary *MizarLynxMemorySnapshot(NSString *requestID, LynxGlobalMemoryUsageResult *r) {
  NSMutableArray *instances = [NSMutableArray array];
  for (LynxInstanceMemoryUsage *row in r.instances) {
    [instances addObject:@{@"instanceId":@(row.instanceId), @"totalBytes":@(row.totalBytes),
      @"elementBytes":@(row.elementBytes), @"elementNodeCount":@(row.elementNodeCount), @"viewBytes":@(row.viewBytes),
      @"mainThreadRuntimeBytes":@(row.mainThreadRuntimeBytes), @"backgroundThreadRuntimeBytes":@(row.backgroundThreadRuntimeBytes)}];
  }
  // 只允许数值、枚举及本轮标记；不序列化 URL、页面标识或 SDK 私有对象。
  NSNull *missing = NSNull.null;
  NSString *status = !r ? @"error" : (r.collectionStatus == LynxMemoryCollectionStatusCompleted ? @"completed" :
    (r.collectionStatus == LynxMemoryCollectionStatusTimeout ? @"timeout" : @"error"));
  return @{@"schema":@1, @"requestId":requestID, @"collectionStatus":status, @"instances":instances,
    @"expectedInstanceCount":r ? @(r.expectedInstanceCount) : missing, @"completedInstanceCount":r ? @(r.completedInstanceCount) : missing,
    @"totalBytes":r ? @(r.totalBytes) : missing,
    // 查询进程物理占用失败时 SDK 返回 0，这不是一份真实的零占用快照。
    @"appBytes":r && r.appBytes > 0 ? @(r.appBytes) : missing,
    @"elementBytes":r ? @(r.elementBytes) : missing, @"elementNodeCount":r ? @(r.elementNodeCount) : missing,
    @"viewBytes":r ? @(r.viewBytes) : missing, @"mainThreadRuntimeBytes":r ? @(r.mainThreadRuntimeBytes) : missing,
    @"backgroundThreadRuntimeBytes":r ? @(r.backgroundThreadRuntimeBytes) : missing,
    @"collectionDurationMs":r ? @(r.collectionDurationMs) : missing};
}

@interface MizarDebugLynxMemory () {
  dispatch_queue_t _queue;
  dispatch_source_t _watch;
  dispatch_source_t _requestWatch;
  ino_t _requestInode;
  NSURL *_directory;
  NSString *_lastID;
  NSObject *_activeToken;
  NSTimeInterval _nextQuery;
  BOOL _busy;
  BOOL _scheduled;
}
- (void)consumeRequest;
@end

@implementation MizarDebugLynxMemory
- (instancetype)init {
  if (!(self = [super init])) return nil;
  _queue = dispatch_queue_create("org.mizar.debug.lynx-memory", DISPATCH_QUEUE_SERIAL);
  __weak typeof(self) weakSelf = self;
  dispatch_async(_queue, ^{
    MizarDebugLynxMemory *owner = weakSelf;
    if (owner) [owner startWatching];
  });
  return self;
}

- (void)startWatching {
  NSFileManager *fs = NSFileManager.defaultManager;
  _directory = [[fs URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask].firstObject URLByAppendingPathComponent:@"mizar-debug" isDirectory:YES];
  if (![fs createDirectoryAtURL:_directory withIntermediateDirectories:YES attributes:@{NSFilePosixPermissions:@0700} error:nil]) return;
  int fd = open(_directory.fileSystemRepresentation, O_EVTONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC);
  if (fd < 0) return;
  _watch = dispatch_source_create(DISPATCH_SOURCE_TYPE_VNODE, fd, DISPATCH_VNODE_WRITE, _queue);
  if (!_watch) { close(fd); return; }
  // 不在重启时重放上次调试请求，只响应新写入的标记。
  _lastID = MizarReadLynxMemoryRequest(_directory);
  __weak typeof(self) weakSelf = self;
  dispatch_source_set_event_handler(_watch, ^{
    [weakSelf refreshRequestWatch];
    [weakSelf consumeRequest];
  });
  dispatch_source_set_cancel_handler(_watch, ^{ close(fd); });
  [self refreshRequestWatch];
  dispatch_resume(_watch);
  // 监听生效后复查，避免注册窗口恰好写入的新请求既没有事件也被遗漏。
  [self consumeRequest];
}

// simctl 可原子替换文件；真机文件传输也可能原地覆盖，后者不会总是产生目录事件。
- (void)refreshRequestWatch {
  NSURL *request = [_directory URLByAppendingPathComponent:@"lynx-memory.request"];
  struct stat st;
  BOOL regular = lstat(request.fileSystemRepresentation, &st) == 0 && S_ISREG(st.st_mode);
  if (_requestWatch && regular && _requestInode == st.st_ino) return;
  if (_requestWatch) { dispatch_source_cancel(_requestWatch); _requestWatch = nil; }
  if (!regular) return;
  int fd = open(request.fileSystemRepresentation, O_EVTONLY | O_NOFOLLOW | O_CLOEXEC);
  if (fd < 0) return;
  if (fstat(fd, &st) != 0 || !S_ISREG(st.st_mode)) { close(fd); return; }
  _requestInode = st.st_ino;
  _requestWatch = dispatch_source_create(DISPATCH_SOURCE_TYPE_VNODE, fd, DISPATCH_VNODE_WRITE | DISPATCH_VNODE_EXTEND, _queue);
  if (!_requestWatch) { close(fd); return; }
  __weak typeof(self) weakSelf = self;
  dispatch_source_set_event_handler(_requestWatch, ^{ [weakSelf consumeRequest]; });
  dispatch_source_set_cancel_handler(_requestWatch, ^{ close(fd); });
  dispatch_resume(_requestWatch);
}

- (void)consumeRequest {
  if (_busy || _scheduled) return;
  NSString *requestID = MizarReadLynxMemoryRequest(_directory);
  if (!requestID || [requestID isEqualToString:_lastID]) return;
  NSTimeInterval now = NSProcessInfo.processInfo.systemUptime;
  __weak typeof(self) weakSelf = self;
  if (now < _nextQuery) {
    _scheduled = YES;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)((_nextQuery-now)*NSEC_PER_SEC)), _queue, ^{
      MizarDebugLynxMemory *owner = weakSelf;
      if (owner) { owner->_scheduled = NO; [owner consumeRequest]; }
    });
    return;
  }
  _lastID = requestID;
  _nextQuery = now + 1.0;
  _busy = YES;
  NSObject *token = _activeToken = [NSObject new];
  dispatch_queue_t queue = _queue;
  // SDK 超时一般会回调；若引擎尚未就绪，仍须结束当前请求并允许后续重试。
  void (^finish)(LynxGlobalMemoryUsageResult *) = ^(LynxGlobalMemoryUsageResult *result) {
    MizarDebugLynxMemory *owner = weakSelf;
    if (!owner || owner->_activeToken != token) return;
    NSData *json = [NSJSONSerialization dataWithJSONObject:MizarLynxMemorySnapshot(requestID, result) options:0 error:nil];
    [json writeToURL:[owner->_directory URLByAppendingPathComponent:@"lynx-memory.json"] options:NSDataWritingAtomic error:nil];
    owner->_activeToken = nil;
    owner->_busy = NO;
    [owner consumeRequest];
  };
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 4 * NSEC_PER_SEC), queue, ^{ finish(nil); });
  [[LynxMemoryUsageQuery sharedInstance] queryLynxGlobalMemoryUsageAsync:^(LynxGlobalMemoryUsageResult *result) {
    dispatch_async(queue, ^{ finish(result); });
  } timeoutMs:2000];
}
- (void)dealloc {
  if (_watch) dispatch_source_cancel(_watch);
  if (_requestWatch) dispatch_source_cancel(_requestWatch);
}
@end
#endif
static BOOL MizarDiagnosticShallow(NSString *value){NSInteger depth=0;BOOL string=NO,escape=NO;for(NSUInteger i=0;i<value.length;i++){unichar c=[value characterAtIndex:i];if(string){if(escape)escape=NO;else if(c=='\\')escape=YES;else if(c=='\"')string=NO;}else if(c=='\"')string=YES;else if(c=='{'||c=='['){if(++depth>32)return NO;}else if(c=='}'||c==']'){if(--depth<0)return NO;}}return depth==0&&!string;}
NSDictionary *MizarLynxDiagnosticPacket(NSString *summary,NSString *fallbackStack){
  NSString *message=@"Lynx runtime error (SDK summary unavailable)",*stack=nil;BOOL recognized=NO;
  if([summary isKindOfClass:NSString.class]&&summary.length&&summary.length<=32768&&[summary lengthOfBytesUsingEncoding:NSUTF8StringEncoding]<=32768){
    NSData *data=[summary dataUsingEncoding:NSUTF8StringEncoding allowLossyConversion:NO];NSString *trimmed=[summary stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];if([trimmed hasPrefix:@"{"]||[trimmed hasPrefix:@"["]){
      id report=data&&MizarDiagnosticShallow(summary)?[NSJSONSerialization JSONObjectWithData:data options:0 error:nil]:nil;id raw=[report isKindOfClass:NSDictionary.class]?report[@"rawError"]:nil;
      if([raw isKindOfClass:NSDictionary.class]&&[raw[@"message"] isKindOfClass:NSString.class]&&[raw[@"message"] length]){message=raw[@"message"];recognized=YES;if([raw[@"stack"] isKindOfClass:NSString.class])stack=raw[@"stack"];}
    }else if(data&&(summary.length<=2048||[summary hasPrefix:@"unhandled rejection:"])){message=summary;recognized=YES;}
  }
  if(recognized&&!stack.length&&[fallbackStack isKindOfClass:NSString.class])stack=fallbackStack;
  return @{@"kind":[message hasPrefix:@"unhandled rejection:"]?@"unhandledRejection":@"error",@"message":[message substringToIndex:MIN(message.length,2048)],@"stack":stack?[stack substringToIndex:MIN(stack.length,4096)]:NSNull.null};
}
