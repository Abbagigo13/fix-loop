export const FAQ_ITEMS = [
  {
    question: "Is this an audit?",
    answer:
      "No. FixLoop is an AI-assisted first draft and an adversarial test pass. A professional audit is still needed for anything holding real funds.",
  },
  {
    question: "Who writes the tests?",
    answer:
      "A model writes them from your plain-English spec. Once written, the test file is hashed and locked before any contract work begins.",
  },
  {
    question: "What if a test itself is wrong?",
    answer:
      "If the test code fails with a TypeError, ReferenceError, or SyntaxError, the engine treats it as a broken test and regenerates it, up to two times per run. Assertion failures and unexpected reverts are treated as contract or breaker findings, not test bugs.",
  },
  {
    question: "What stops the model editing tests?",
    answer:
      "Contract repair prompts only return contract source, and the engine checks the locked test hash before every attempt. If a locked file changes, the run stops with an error. Only the engine can re-lock tests after a broken-test regeneration.",
  },
  {
    question: "Which models does it use?",
    answer:
      "Whatever model is set in FIXLOOP_MODEL. If it is missing, the engine falls back to the nexus router, which selects open-weight Fireworks models. The resolved model is recorded on each run.",
  },
  {
    question: "What are the limits?",
    answer:
      "It is a local, single-user tool: one run at a time, six contract attempts, two test regenerations, three breaker rounds, a 1,500-character spec limit, and basic rate limiting. It cannot prove a contract is safe.",
  },
];
