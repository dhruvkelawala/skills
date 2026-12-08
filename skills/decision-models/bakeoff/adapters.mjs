// Turns one bakeoff question into each provider's request, and each provider's answer back into probabilities.
// Every adapter gets the same state text and the same question; only the wire format differs.

/**
 * @typedef {{ type: 'noul', instructions: string, criteria?: { true: string, false: string } }
 *   | { type: 'choice', instructions: string, criteria: Record<string, string> }} Question
 * @typedef {{ probabilities: Record<string, number>, inputTokens: number | null, model: string | null }} Answer
 */

const QUESTION_ID = 'decision';

export const ADAPTERS = {
  // Vercel AI Gateway's decision endpoint, as @ai-sdk/gateway 4.0.115 calls it: one URL, the model in a header.
  gateway: {
    headers(contestant) {
      return {
        'ai-decision-model-specification-version': '4',
        'ai-model-id': contestant.model,
        'ai-gateway-protocol-version': '0.0.1',
        'ai-gateway-auth-method': 'api-key',
      };
    },
    request(contestant, state, question) {
      const asked = { type: question.type === 'noul' ? 'boolean' : 'choice', instructions: question.instructions };
      if (question.criteria) asked.criteria = question.criteria;
      return {
        stateParts: [{ type: 'text', text: state }],
        questions: { [QUESTION_ID]: asked },
        // `only` holds the request to the named provider through a plain model rewrite (not a virtual model's own restriction).
        providerOptions: { gateway: { disallowPromptTraining: true, only: [contestant.provider] } },
      };
    },
    answer(body) {
      const answer = body?.answers?.[QUESTION_ID];
      if (answer && !['boolean', 'choice'].includes(answer.type)) throw new AnswerError(answer.type);
      const cost = Number(body?.providerMetadata?.gateway?.cost);
      const routing = body?.providerMetadata?.gateway?.routing;
      return {
        // Every model that answered, after any routing rule or fallback; the runner requires exactly the one asked for.
        servedModels: [...new Set(routing?.modelAttempts?.filter((m) => m.success).map((m) => m.canonicalSlug) ?? [routing?.canonicalSlug].filter(Boolean))],
        probabilities: answer?.type === 'boolean' ? noul(answer.probability) : answer?.probabilities,
        inputTokens: body?.usage?.inputTokens ?? null,
        model: body?.model ?? null,
        costUsd: Number.isFinite(cost) ? cost : null,
      };
    },
  },

  systemone: {
    request(contestant, state, question) {
      return { model: contestant.model, state, questions: { [QUESTION_ID]: question } };
    },
    answer(body) {
      const payload = body?.result && 'success' in body ? body.result : body; // Cloudflare wraps the answer.
      const answer = payload?.answers?.[QUESTION_ID];
      return {
        probabilities: answer?.type === 'noul' || typeof answer?.noul === 'number' ? noul(answer.noul) : answer?.probabilities,
        inputTokens: payload?.usage?.input_tokens ?? null,
        model: payload?.model ?? null,
      };
    },
  },

  openai: {
    request(contestant, state, question) {
      const asked = { name: QUESTION_ID, instructions: question.instructions };
      if (question.type === 'noul') {
        Object.assign(asked, { type: 'predicate', instructions: withFoldedCriteria(question) });
      } else {
        Object.assign(asked, {
          type: 'choice',
          choices: Object.entries(question.criteria).map(([value, description]) => ({ value, description })),
        });
      }
      return { model: contestant.model, input: state, questions: [asked] };
    },
    answer(body) {
      const answer = body?.answers?.find((a) => a.name === QUESTION_ID);
      if (answer?.type === 'refusal') throw new AnswerError('refused');
      const probabilities = answer?.type === 'predicate'
        ? noul(answer.probability)
        : Object.fromEntries((answer?.probabilities ?? []).map((p) => [p.value, p.probability]));
      return { probabilities, inputTokens: body?.usage?.input_tokens ?? null, model: body?.model ?? null };
    },
  },

  gemini: {
    request(contestant, state, question) {
      const asked = { type: question.type, instructions: question.instructions };
      if (question.type === 'noul' && question.criteria) {
        asked.criteria = { true_description: question.criteria.true, false_description: question.criteria.false };
      } else if (question.type === 'choice') {
        asked.criteria = question.criteria;
      }
      return { model: contestant.model, input: state, questions: { [QUESTION_ID]: asked } };
    },
    answer(body) {
      const answer = body?.answers?.[QUESTION_ID];
      return {
        probabilities: answer?.type === 'noul' ? noul(answer.noul) : answer?.probabilities,
        inputTokens: body?.usage?.total_input_tokens ?? null,
        model: body?.model ?? null,
      };
    },
  },
};

export class AnswerError extends Error {}

/** OpenAI's predicate takes no criteria, so the yes and no definitions join the instructions. */
function withFoldedCriteria({ instructions, criteria }) {
  return criteria ? `${instructions}\nAnswer yes when: ${criteria.true}\nAnswer no when: ${criteria.false}` : instructions;
}

function noul(p) {
  return typeof p === 'number' ? { true: p, false: 1 - p } : undefined;
}

/** Validates an adapter's answer against the options asked, so a malformed reply is an error, not a guess. */
export function checkedAnswer(adapter, body, question) {
  const answer = ADAPTERS[adapter].answer(body);
  const options = question.type === 'noul' ? ['true', 'false'] : Object.keys(question.criteria);
  const probabilities = answer.probabilities;
  if (!probabilities || !options.every((o) => Number.isFinite(probabilities[o]))) {
    throw new AnswerError(`answer is missing probabilities for: ${options.filter((o) => !Number.isFinite(probabilities?.[o])).join(', ')}`);
  }
  const asked = options.map((o) => probabilities[o]);
  const total = asked.reduce((sum, p) => sum + p, 0);
  // Every stored answer in the December runs summed to within 0.02 of 1.
  if (asked.some((p) => p < 0 || p > 1) || Math.abs(total - 1) > 0.02) {
    throw new AnswerError(`answer is missing a probability distribution: values ${asked.join(', ')}`);
  }
  return { ...answer, probabilities: Object.fromEntries(options.map((o) => [o, probabilities[o]])) };
}
