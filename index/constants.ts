/**
 * What the sqlite storage layer needs to name: the oldest runtime with an
 * unflagged embedded sqlite driver. Every other scope is the caller's and arrives
 * as an argument.
 */
// The embedded sqlite driver is unflagged from this runtime version onwards.
const MIN_NODE_VERSION = "22.13.0";

export { MIN_NODE_VERSION };
