/**
 * Commit message subject helpers.
 *
 * Git treats the first line of the message as the subject; the convention caps
 * it at 72 characters so `git log --oneline` and forge lists stay readable.
 */

export const SUBJECT_LIMIT = 72

/** Conventional Commits types offered by the commit panel, most common first. */
export const COMMIT_TYPES = ['feat', 'fix', 'docs', 'refactor', 'test', 'chore', 'perf', 'build', 'ci', 'style'] as const

const TYPE_PREFIX = /^[a-z]+(\([^)\n]*\))?!?: ?/

/**
 * Put `type` in front of the subject. An existing Conventional Commits prefix
 * is replaced, keeping its scope and breaking-change mark.
 */
export function applyCommitType(message: string, type: string): string {
  const match = TYPE_PREFIX.exec(message)
  if (!match) return `${type}: ${message}`
  const rest = match[0].replace(/^[a-z]+/, '').replace(/: ?$/, '')
  return `${type}${rest}: ${message.slice(match[0].length)}`
}

/** Length of the subject: everything before the first newline. */
export function subjectLength(message: string): number {
  const newline = message.indexOf('\n')
  return newline === -1 ? message.length : newline
}

/** Characters left before {@link SUBJECT_LIMIT}; negative once it is exceeded. */
export function subjectRemaining(message: string): number {
  return SUBJECT_LIMIT - subjectLength(message)
}
