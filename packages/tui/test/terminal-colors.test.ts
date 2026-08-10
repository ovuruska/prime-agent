import assert from "node:assert";
import { afterEach, describe, it } from "node:test";
import {
	bestAnsiColor,
	blendColor,
	clearDefaultTerminalColors,
	detectBackgroundFromColorFgBg,
	getTerminalBackgroundKind,
	isLightColor,
	parseOscColorResponse,
	readableForegroundForBackground,
	rgbTo256,
	rgbToHex,
	setDefaultTerminalColors,
} from "../src/terminal-colors.js";

describe("terminal color utilities", () => {
	afterEach(() => {
		clearDefaultTerminalColors();
	});

	it("parses OSC 10/11 RGB responses with ST or BEL terminators", () => {
		assert.deepStrictEqual(parseOscColorResponse("\x1b]10;rgb:ffff/8000/0000\x1b\\"), {
			kind: "foreground",
			rgb: { r: 255, g: 128, b: 0 },
		});
		assert.deepStrictEqual(parseOscColorResponse("\x1b]10;rgb:fff/800/000\x1b\\"), {
			kind: "foreground",
			rgb: { r: 255, g: 128, b: 0 },
		});
		assert.deepStrictEqual(parseOscColorResponse("\x1b]11;rgb:00/5f/87\x07"), {
			kind: "background",
			rgb: { r: 0, g: 95, b: 135 },
		});
	});

	it("ignores invalid OSC color responses", () => {
		assert.strictEqual(parseOscColorResponse("\x1b]12;rgb:ffff/ffff/ffff\x1b\\"), undefined);
		assert.strictEqual(parseOscColorResponse("\x1b]11;not-a-color\x1b\\"), undefined);
	});

	it("classifies lightness and blends colors", () => {
		assert.strictEqual(isLightColor({ r: 255, g: 255, b: 255 }), true);
		assert.strictEqual(isLightColor({ r: 0, g: 0, b: 0 }), false);
		assert.deepStrictEqual(blendColor({ r: 255, g: 255, b: 255 }, { r: 0, g: 0, b: 0 }, 0.12), {
			r: 31,
			g: 31,
			b: 31,
		});
		assert.deepStrictEqual(blendColor({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 }, 0.04), {
			r: 245,
			g: 245,
			b: 245,
		});
	});

	it("maps RGB colors to truecolor and 256-color values", () => {
		assert.strictEqual(rgbToHex({ r: 0, g: 95, b: 135 }), "#005f87");
		assert.strictEqual(rgbTo256({ r: 0, g: 95, b: 135 }), 24);
		assert.strictEqual(bestAnsiColor({ r: 0, g: 95, b: 135 }, "truecolor"), "#005f87");
		assert.strictEqual(bestAnsiColor({ r: 0, g: 95, b: 135 }, "256color"), 24);
		assert.strictEqual(bestAnsiColor({ r: 0, g: 95, b: 135 }, "ansi16"), "");
	});

	it("uses probed background before COLORFGBG fallback", () => {
		const previous = process.env.COLORFGBG;
		process.env.COLORFGBG = "0;15";
		try {
			assert.strictEqual(detectBackgroundFromColorFgBg(), "light");
			assert.strictEqual(getTerminalBackgroundKind(), "light");
			setDefaultTerminalColors({
				foreground: { r: 255, g: 255, b: 255 },
				background: { r: 0, g: 0, b: 0 },
			});
			assert.strictEqual(getTerminalBackgroundKind(), "dark");
		} finally {
			if (previous === undefined) {
				delete process.env.COLORFGBG;
			} else {
				process.env.COLORFGBG = previous;
			}
		}
	});

	it("picks a readable foreground for dark and light input surfaces", () => {
		// White text on a dark surface, black on a light surface: the entered
		// text never inherits a low-contrast terminal-default foreground.
		assert.deepStrictEqual(readableForegroundForBackground({ r: 30, g: 30, b: 40 }), { r: 255, g: 255, b: 255 });
		assert.deepStrictEqual(readableForegroundForBackground({ r: 235, g: 235, b: 220 }), { r: 0, g: 0, b: 0 });
	});

	it("keeps the chosen foreground high-contrast across the luminance boundary", () => {
		const luminance = (rgb: { r: number; g: number; b: number }) => 0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b;
		for (const surface of [
			{ r: 0, g: 0, b: 0 },
			{ r: 64, g: 72, b: 90 },
			{ r: 127, g: 127, b: 127 },
			{ r: 128, g: 128, b: 128 },
			{ r: 200, g: 210, b: 190 },
			{ r: 255, g: 255, b: 255 },
		]) {
			const fg = readableForegroundForBackground(surface);
			const contrast = Math.abs(luminance(fg) - luminance(surface));
			// Black or white against the mid-gray worst case still clears half the range.
			assert.ok(contrast >= 127, `low contrast ${contrast} for surface ${JSON.stringify(surface)}`);
		}
	});
});
