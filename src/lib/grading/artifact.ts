/**
 * Normalises a submitted artifact before it is sent to a grading model.
 *
 * Uploaded Jupyter notebooks are stored as raw `.ipynb` JSON. Most of that
 * payload is cell output (tables, plots, base64 images), which can be hundreds
 * of kilobytes and says nothing about the student's code. Sending it verbatim
 * wastes the model's context and causes truncated or timed-out grades, so the
 * notebook is converted to readable markdown + code and its outputs are
 * dropped. Plain source files are kept as they are, with a hard size cap.
 */

export type PreparedArtifact = {
  code: string;
  notebook: boolean;
  /** True when the artifact was cut down to fit the prompt budget. */
  truncated: boolean;
};

/** Roughly 20k tokens: comfortably inside every supported model's context. */
export const MAX_ARTIFACT_CHARS = 80_000;

const TRUNCATION_MARKER = "\n\n[the rest of the artifact was truncated]";

type NotebookCell = {
  cell_type?: unknown;
  source?: unknown;
};

function cellSource(source: unknown): string {
  if (Array.isArray(source)) {
    return source.filter((part): part is string => typeof part === "string").join("");
  }
  return typeof source === "string" ? source : "";
}

function notebookToText(cells: NotebookCell[]): string {
  const parts: string[] = [];

  for (const cell of cells) {
    const source = cellSource(cell.source).trim();
    if (!source) continue;

    if (cell.cell_type === "code") {
      parts.push(`\`\`\`python\n${source}\n\`\`\``);
    } else if (cell.cell_type === "markdown" || cell.cell_type === "raw") {
      parts.push(source);
    }
  }

  return parts.join("\n\n");
}

function parseNotebook(text: string): NotebookCell[] | null {
  const trimmed = text.trimStart();
  if (!trimmed.startsWith("{")) return null;

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const cells = (parsed as { cells?: unknown }).cells;
    if (!Array.isArray(cells)) return null;
    return cells.filter(
      (cell): cell is NotebookCell =>
        Boolean(cell) && typeof cell === "object" && !Array.isArray(cell),
    );
  } catch {
    return null;
  }
}

function clamp(text: string): { code: string; truncated: boolean } {
  if (text.length <= MAX_ARTIFACT_CHARS) return { code: text, truncated: false };
  return {
    code: text.slice(0, MAX_ARTIFACT_CHARS) + TRUNCATION_MARKER,
    truncated: true,
  };
}

export function prepareArtifact(codeText: string): PreparedArtifact {
  const cells = parseNotebook(codeText);

  if (cells) {
    const text = notebookToText(cells);
    // A notebook whose cells are all empty still deserves an explanation,
    // not the raw JSON payload.
    const usable = text.trim() || "(the notebook contains no code or text cells)";
    return { ...clamp(usable), notebook: true };
  }

  return { ...clamp(codeText), notebook: false };
}
