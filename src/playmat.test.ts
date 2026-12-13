import { existsSync, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, test } from 'vitest';

/**
 * The print-and-play set is four landscape pages in a fixed order: the intro, the rulesheet, then the two
 * mat halves that tape together. Copy added to `playmat/rules.tex` once pushed the rules columns onto a
 * fifth page, which is invisible until the sheets are printed, so the built PDF is counted here.
 *
 * The PDF is a build artefact, not a source file: rebuild it with `cd playmat && latexmk -pdf rules.tex`
 * before running this, the way `docs/` is rebuilt before a push.
 */
const countPages = (pdf: Buffer): number => {
	const text = pdf.toString('latin1');
	let pages = 0;
	// Page dictionaries live in a compressed object stream (PDF 1.5+), so the page count is inside the
	// FlateDecode streams rather than in the plain bytes of the file.
	const marker = /stream\r?\n/g;
	for (let match = marker.exec(text); match; match = marker.exec(text)) {
		const start = match.index + match[0].length;
		const end = text.indexOf('endstream', start);
		if (end < 0) continue;
		let body: string;
		try {
			body = inflateSync(pdf.subarray(start, end)).toString('latin1');
		} catch {
			continue; // an image or a font: not an object stream
		}
		pages += (body.match(/\/Type\s*\/Page(?![s])/g) ?? []).length;
	}
	return pages;
};

describe('the print-and-play set', () => {
	test('is four pages: the intro, the rulesheet, and the two mat halves', () => {
		const file = 'playmat/rules.pdf';
		expect(existsSync(file), `${file} is missing — run \`cd playmat && latexmk -pdf rules.tex\``).toBe(true);
		const pdf = readFileSync(file);
		expect(pdf.subarray(0, 4).toString(), `${file} is not a PDF`).toBe('%PDF');
		expect(countPages(pdf), `${file} is not four pages — check that the rules still fit page 2`).toBe(4);
	});
});
