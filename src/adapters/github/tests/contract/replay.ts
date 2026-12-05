// Serves recorded GitHub HTTP responses to the adapter in place of fetch. No
// network. Requests must arrive in the recorded order and match the recorded
// method, path, Accept header and body fields. A mismatch is collected in
// problems() rather than thrown, because Octokit would turn a throw into a
// rejection that a "rejects" case would accept.

import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

const interactionSchema = z.strictObject({
  request: z.strictObject({
    method: z.enum(["GET", "POST", "PATCH", "PUT", "DELETE"]),
    /** As sent, URL-encoded: /repos/acme/widgets/issues/7/labels/agent%3Areview */
    path: z.string(),
    /** Only checked when recorded. */
    accept: z.string().optional(),
    /** Fields the JSON request body must contain. Only checked when recorded. */
    body: z.record(z.string(), z.unknown()).optional(),
    /** A field the GraphQL query must name. Only checked when recorded. */
    query: z.string().optional(),
  }),
  response: z.strictObject({
    status: z.number(),
    /** A string is sent as is (e.g. a diff); anything else as JSON. */
    body: z.unknown(),
    contentType: z.string().default("application/json; charset=utf-8"),
  }),
});

export const recordingSchema = z.strictObject({
  /** Where the recording came from and how it was cleaned. */
  source: z.string(),
  interactions: z.array(interactionSchema),
});

export type Recording = z.infer<typeof recordingSchema>;

export const RECORDINGS_DIR = new URL("./recordings/", import.meta.url);

export const loadRecording = (name: string): Recording =>
  recordingSchema.parse(
    JSON.parse(readFileSync(new URL(`${name}.json`, RECORDINGS_DIR), "utf8"))
  );

const headerOf = (init: RequestInit | undefined, name: string) =>
  new Headers(init?.headers).get(name) ?? undefined;

const bodyOf = (init: RequestInit | undefined): unknown =>
  typeof init?.body === "string" ? JSON.parse(init.body) : undefined;

type SentRequest = {
  method: string;
  path: string;
  init: RequestInit | undefined;
};

const mismatches = (
  expected: Recording["interactions"][number]["request"],
  { method, path, init }: SentRequest
): string[] => {
  const want = `${expected.method} ${expected.path}`;
  const got = `${method} ${path}`;
  if (want !== got) return [`expected ${want}, got ${got}`];
  const problems: string[] = [];
  const accept = headerOf(init, "accept");
  if (expected.accept !== undefined && accept !== expected.accept) {
    problems.push(`${got}: expected Accept ${expected.accept}, got ${accept}`);
  }
  const body = z.record(z.string(), z.unknown()).catch({}).parse(bodyOf(init));
  for (const [field, value] of Object.entries(expected.body ?? {})) {
    if (!isDeepStrictEqual(body[field], value)) {
      problems.push(
        `${got}: expected body.${field} ${JSON.stringify(value)}, ` +
          `got ${JSON.stringify(body[field])}`
      );
    }
  }
  const query = z.string().catch("").parse(body["query"]);
  if (expected.query !== undefined && !query.includes(expected.query)) {
    problems.push(`${got}: expected a query naming ${expected.query}`);
  }
  return problems;
};

export const replayFetch = (recording: Recording) => {
  const pending = [...recording.interactions];
  const problems: string[] = [];

  const fetch = async (
    input: string | URL | Request,
    init?: RequestInit
  ): Promise<Response> => {
    const url = new URL(input instanceof Request ? input.url : input);
    const method = (init?.method ?? "GET").toUpperCase();
    const next = pending.shift();
    if (!next) {
      problems.push(`unrecorded request ${method} ${url.pathname}`);
      return new Response("unrecorded", { status: 599 });
    }
    problems.push(
      ...mismatches(next.request, { method, path: url.pathname, init })
    );
    const { status, body, contentType } = next.response;
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return new Response(status === 204 ? null : text, {
      status,
      headers: { "content-type": contentType },
    });
  };

  return {
    fetch,
    problems: () => [
      ...problems,
      ...pending.map(
        (interaction) =>
          `recorded but not requested: ${interaction.request.method} ${interaction.request.path}`
      ),
    ],
  };
};
