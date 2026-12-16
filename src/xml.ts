const XML_UNSAFE = /[&<>"'\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]/u;
const XML_ALL = new RegExp(XML_UNSAFE, 'gu');
const XML_ENT: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// Unicode mode matches a lone surrogate, never half of a valid pair.
export function escapeXml(value: string): string {
	if (!XML_UNSAFE.test(value)) return value;
	return value.replace(XML_ALL, (ch) => Object.hasOwn(XML_ENT, ch) ? XML_ENT[ch]! : '\ufffd');
}
