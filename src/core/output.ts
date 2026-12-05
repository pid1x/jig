// Structured output: tell the agent the shape, then parse what it returns.
// Agent output is untrusted input, so it is parsed once, here.

import { z } from "zod";

export const OUTPUT_TAG = "output";

export const outputInstructions = (schema: z.ZodType): string =>
  [
    `When you are done, reply with one JSON object inside <${OUTPUT_TAG}>`,
    `and </${OUTPUT_TAG}> tags. It must match this JSON Schema:`,
    "",
    JSON.stringify(z.toJSONSchema(schema), null, 2),
  ].join("\n");

export class InvalidOutputError extends Error {
  override name = "InvalidOutputError";
}

export const parseOutput = <Output>(
  schema: z.ZodType<Output>,
  raw: string | undefined
): Output => {
  if (raw === undefined) {
    throw new InvalidOutputError(
      `The agent returned no <${OUTPUT_TAG}> tag, so there is nothing to apply.`
    );
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new InvalidOutputError(
      `The agent's <${OUTPUT_TAG}> is not valid JSON:\n${raw}`
    );
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new InvalidOutputError(
      `The agent's output does not match the task's schema:\n${z.prettifyError(parsed.error)}`
    );
  }
  return parsed.data;
};
