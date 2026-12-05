/** Typed editor error. `code` is stable and tested; `details` are human-readable reasons shown next to the refusal. */
export class EditError extends Error {
  code: string;
  details: string[];
  constructor(code: string, message: string, details: string[] = []) { super(message); this.code = code; this.details = details; this.name = 'EditError'; }
}
