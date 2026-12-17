export interface IncludesPayload {
  /** Virtual POSIX base path of the Markdown document's directory (e.g. '/__ws__/examples/'). */
  rootBase: string;
  /** Map of virtual POSIX path (e.g. '/__ws__/examples/shared.puml') -> file contents. */
  files: Record<string, string>;
  /** True on case-insensitive hosts (Windows, macOS) so webview loader can match casing variants. */
  caseInsensitive?: boolean;
}

export const EMPTY_INCLUDES: IncludesPayload = {
  rootBase: '/__ws__/',
  files: {},
};
