export interface Problem {
  line: number;
  code: string;
  message: string;
}

export class ImportFailed extends Error {
  constructor(readonly problems: Problem[]) {
    super(problems.map((p) => `Line ${p.line}: ${p.message}`).join("\n"));
  }
}

/** One row cannot be used. The caller adds the line number and goes on with the next row. */
export class RowError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
