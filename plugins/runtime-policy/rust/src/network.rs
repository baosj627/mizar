//! 只做连接调度，不持有请求、来源、账号或重放权限。
//! bit 0 表示宿主已验证普通 HTTPS 只读 GET/HEAD；bit 1 表示保守期或已回退。
const ELIGIBLE_READ: i32 = 1;
const CONSERVATIVE: i32 = 2;

const REGULAR: i32 = 0;
const LONG_READ: i32 = 1;
const SHORT_READ: i32 = 2;
const SYSTEM_READ: i32 = 3;

/// 低两位为连接池，高位为 H3 建连预算（毫秒，0 表示沿用原期限）。
/// 负数要求调用端退回原生策略；零超时表示没有框架截止时间。
pub fn plan(flags: i32, timeout_ms: i32) -> i32 {
    if timeout_ms < 0 || flags & !(ELIGIBLE_READ | CONSERVATIVE) != 0 {
        return -1;
    }
    if flags & ELIGIBLE_READ == 0 {
        return REGULAR;
    }
    if flags & CONSERVATIVE != 0 {
        return SYSTEM_READ;
    }

    let pool = if (1..=10_000).contains(&timeout_ms) {
        SHORT_READ
    } else {
        LONG_READ
    };
    // 只限制握手，不截断传输或延长原始期限；给系统协商保留至少 2/3。
    let connect_ms = if timeout_ms >= 2_000 {
        (timeout_ms / 3).min(1_500)
    } else {
        0
    };
    (connect_ms << 2) | pool
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_hint_cannot_promote_a_write_or_enable_a_second_probe() {
        for timeout in [0, 1, 2_000, 10_000, 10_001, i32::MAX] {
            assert_eq!(plan(0, timeout), REGULAR);
            assert_eq!(plan(CONSERVATIVE, timeout), REGULAR);
            assert_eq!(plan(ELIGIBLE_READ | CONSERVATIVE, timeout), SYSTEM_READ);
        }
        for flags in [-1, 4, 5, i32::MAX] {
            assert!(plan(flags, 6_000) < 0);
        }
        assert!(plan(ELIGIBLE_READ, -1) < 0);
    }

    #[test]
    fn short_read_and_probe_thresholds_are_independent() {
        for (ms, pool, budget) in [
            (0, LONG_READ, 0),
            (1, SHORT_READ, 0),
            (1_999, SHORT_READ, 0),
            (2_000, SHORT_READ, 666),
            (4_499, SHORT_READ, 1_499),
            (4_500, SHORT_READ, 1_500),
            (10_000, SHORT_READ, 1_500),
            (10_001, LONG_READ, 1_500),
            (i32::MAX, LONG_READ, 1_500),
        ] {
            let result = plan(ELIGIBLE_READ, ms);
            assert_eq!(result & 3, pool);
            assert_eq!(result >> 2, budget);
        }
    }
}
