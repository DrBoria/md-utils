// One value → its JSON text. `JSON.stringify` is typed as returning `string` but
// returns `undefined` for `undefined`, a function and a symbol. The error keeps
// its historical `writeJson:` prefix: callers and tests read that text.
const encodeJson = (value: unknown, where: string): string => {
	const text: string | undefined = JSON.stringify(value);
	if (text === undefined) throw new TypeError(`writeJson: ${where} is not representable as JSON`);

	return text;
};

export { encodeJson };
