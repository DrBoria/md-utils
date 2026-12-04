// The node-only entry of `@md-code/utils/chain`: the `worker_threads` runtime a
// tool hands to `createChain`, plus what a worker module and a rule ask about the
// thread they run in. The pure surface lives in `@md-code/utils/chain`.
export { nodeAdapter, runSync } from "./node-runtime";
export { inWorkerThread, workerEntry } from "./node-worker";
