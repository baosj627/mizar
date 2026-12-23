/** Match TypeScript's source substitution for Node-style .js import specifiers.
 * Keep the original .js fallback: actual JavaScript dependencies stay valid.
 * This is resolution only; it never rewrites authored imports or emitted URLs.
 */
export function taroTypeScriptExtensionAliases(current = {}) {
  return { ...current, '.js': ['.ts', '.tsx', '.js'] };
}
