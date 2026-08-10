import { beforeEach, describe, expect, it, vi } from "vitest";
import { getModel } from "../src/models.js";
import { streamOpenAICompletions } from "../src/providers/openai-completions.js";
import type { Model } from "../src/types.js";

interface CapturedParams {
	messages: Array<{
		role: string;
		content: string | null;
	}>;
}

const mockState = vi.hoisted(() => ({
	lastParams: undefined as CapturedParams | undefined,
}));

vi.mock("openai", () => {
	class FakeOpenAI {
		chat = {
			completions: {
				create: (params: CapturedParams) => {
					mockState.lastParams = params;
					const stream = {
						async *[Symbol.asyncIterator]() {
							yield {
								id: "chatcmpl-test",
								choices: [{ delta: {}, finish_reason: "stop" }],
								usage: {
									prompt_tokens: 10,
									completion_tokens: 1,
									prompt_tokens_details: { cached_tokens: 0 },
									completion_tokens_details: { reasoning_tokens: 0 },
								},
							};
						},
					};
					const promise = Promise.resolve(stream) as Promise<typeof stream> & {
						withResponse: () => Promise<{
							data: typeof stream;
							response: { status: number; headers: Headers };
						}>;
					};
					promise.withResponse = async () => ({
						data: stream,
						response: { status: 200, headers: new Headers() },
					});
					return promise;
				},
			},
		};
	}

	return { default: FakeOpenAI };
});

async function capturePayload(model: Model<"openai-completions">): Promise<CapturedParams> {
	await streamOpenAICompletions(
		model,
		{
			systemPrompt: "System prompt",
			messages: [{ role: "user", content: "Hello", timestamp: Date.now() }],
			tools: [],
		},
		{ apiKey: "test-key" },
	).result();

	if (!mockState.lastParams) {
		throw new Error("Expected payload to be captured");
	}

	return mockState.lastParams;
}

describe("openai-completions DeepInfra developer role", () => {
	beforeEach(() => {
		mockState.lastParams = undefined;
	});

	// DeepInfra's OpenAI-compatible backend only accepts system|user|assistant|tool
	// roles; a "developer" role fails its non-discriminated message union and surfaces
	// as a misleading "Input should be <ChatMessageRole.TOOL: 'tool'>" 422.
	it("emits the system prompt with role 'system' for a DeepInfra reasoning model", async () => {
		const model = getModel("deepinfra", "deepseek-ai/DeepSeek-V4-Flash-0731");
		expect(model.reasoning).toBe(true);

		const params = await capturePayload(model);
		const instruction = params.messages.find((message) => message.role === "system" || message.role === "developer");

		expect(instruction).toBeDefined();
		expect(instruction?.role).toBe("system");
		expect(params.messages.some((message) => message.role === "developer")).toBe(false);
	});
});
