/**
 * The version of the stored checkpoint shape: bump when its meaning changes.
 * A checkpoint written by another version is not trusted, and the resumed run
 * simply starts from the whole plan.
 */
const CHECKPOINT_VERSION = 1;

export { CHECKPOINT_VERSION };
