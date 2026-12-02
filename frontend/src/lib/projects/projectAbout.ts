// What an imported project is: the GitHub repository it came from and that repository's own
// description ("Free modern URL shortener"). Saved with the design (graph.about) so Archie can
// say what the system is for, not only which boxes it has. The description is third-party text:
// it reaches the AI as data inside a block, never as instructions.

export type ProjectAbout = {
  // "owner/name" on GitHub.
  repository: string;
  description?: string;
};

export const MAX_ABOUT_DESCRIPTION_LENGTH = 300;
export const REPOSITORY_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// One line of plain text: control characters and runs of whitespace become single spaces.
export function cleanDescription(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_ABOUT_DESCRIPTION_LENGTH);
}

// Strict check for data sent to the server: the first problem, or null when valid.
export function aboutProblem(raw: unknown, path: string): string | null {
  if (!isRecord(raw)) return `${path} must be an object.`;
  const extra = Object.keys(raw).find((key) => key !== "repository" && key !== "description");
  if (extra) return `${path} has an unknown key "${extra}".`;
  if (typeof raw.repository !== "string" || !REPOSITORY_PATTERN.test(raw.repository)) return `${path}.repository must be "owner/name".`;
  if (raw.description !== undefined) {
    if (typeof raw.description !== "string" || !raw.description.trim()) return `${path}.description must be non-empty text.`;
    if (raw.description.length > MAX_ABOUT_DESCRIPTION_LENGTH) return `${path}.description can be at most ${MAX_ABOUT_DESCRIPTION_LENGTH} characters.`;
    if (cleanDescription(raw.description) !== raw.description) return `${path}.description must be one line of plain text.`;
  }
  return null;
}

// Lenient read of stored data: a usable value, or undefined.
export function sanitizeAbout(raw: unknown): ProjectAbout | undefined {
  if (!isRecord(raw) || typeof raw.repository !== "string" || !REPOSITORY_PATTERN.test(raw.repository)) return undefined;
  const description = typeof raw.description === "string" ? cleanDescription(raw.description) : "";
  return { repository: raw.repository, ...(description ? { description } : {}) };
}

// From a repository as GitHub reports it.
export function aboutFromRepository(nameWithOwner: string, description: string | null): ProjectAbout | undefined {
  return sanitizeAbout({ repository: nameWithOwner, description });
}
