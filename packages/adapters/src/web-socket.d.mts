export function createWebSockets(browser: unknown, publish: (event: import('../../core/src/socket.ts').SocketEvent) => void): {
  invoke(action: string,input?: unknown):Promise<null>;
  capabilities(): import('../../core/src/socket.ts').SocketCapabilities;
  dispose():void;
};
export function createWebSocketPortFactory(browser: unknown): {
  disposeSocket(socketId:string):void;
  createSocket(wire: import('../../core/src/socket.ts').SocketWire,publish:(event:import('../../core/src/socket.ts').SocketEvent)=>void):Promise<import('../../core/src/socket.ts').SocketTransport>;
  capabilities(): import('../../core/src/socket.ts').SocketCapabilities;
  dispose():void;
};
