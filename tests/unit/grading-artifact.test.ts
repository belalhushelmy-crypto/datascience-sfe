import { describe, expect, it } from "vitest";
import {
  MAX_ARTIFACT_CHARS,
  prepareArtifact,
} from "../../src/lib/grading/artifact";

function notebook(cells: unknown[]): string {
  return JSON.stringify({
    cells,
    metadata: { kernelspec: { name: "python3" } },
    nbformat: 4,
    nbformat_minor: 5,
  });
}

describe("prepareArtifact", () => {
  it("keeps code and markdown cells but drops outputs", () => {
    const raw = notebook([
      {
        cell_type: "markdown",
        source: ["# Task 5\n", "Load the data."],
      },
      {
        cell_type: "code",
        source: ["import pandas as pd\n", "df = pd.read_csv('data.csv')"],
        outputs: [
          {
            output_type: "display_data",
            data: { "image/png": "iVBORw0KGgo" + "A".repeat(50_000) },
          },
        ],
      },
    ]);

    const artifact = prepareArtifact(raw);

    expect(artifact.notebook).toBe(true);
    expect(artifact.truncated).toBe(false);
    expect(artifact.code).toContain("# Task 5");
    expect(artifact.code).toContain("```python");
    expect(artifact.code).toContain("pd.read_csv('data.csv')");
    expect(artifact.code).not.toContain("iVBORw0KGgo");
  });

  it("returns plain source untouched", () => {
    const code = "print('hello')\n";
    const artifact = prepareArtifact(code);
    expect(artifact).toEqual({ code, notebook: false, truncated: false });
  });

  it("falls back to the raw text when the JSON is not a notebook", () => {
    const code = '{"score": 1}';
    const artifact = prepareArtifact(code);
    expect(artifact.notebook).toBe(false);
    expect(artifact.code).toBe(code);
  });

  it("caps very large artifacts", () => {
    const code = "x = 1\n".repeat(MAX_ARTIFACT_CHARS);
    const artifact = prepareArtifact(code);
    expect(artifact.truncated).toBe(true);
    expect(artifact.code.length).toBeLessThan(code.length);
    expect(artifact.code.endsWith("[the rest of the artifact was truncated]")).toBe(true);
  });

  it("explains an empty notebook instead of echoing its JSON", () => {
    const artifact = prepareArtifact(notebook([{ cell_type: "code", source: [] }]));
    expect(artifact.notebook).toBe(true);
    expect(artifact.code).toContain("no code or text cells");
  });
});
