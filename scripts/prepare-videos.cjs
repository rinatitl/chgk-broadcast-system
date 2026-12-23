const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const root = path.join(__dirname, "..");
const games = path.join(root, "assets/chgk-main/games");
const cache = path.join(root, "video-cache");
const ffmpeg = process.env.FFMPEG_PATH || (process.platform === "win32"
	? require.resolve("@ffmpeg-installer/win32-x64/ffmpeg.exe") : "ffmpeg");

async function prepare(name) {
	const input = path.join(games, name);
	const probe = spawnSync(ffmpeg, ["-hide_banner", "-i", input], { encoding: "utf8", windowsHide: true });
	if (probe.error) throw probe.error;
	const match = probe.stderr.match(/Video:.*?\b(\d{2,5})x(\d{2,5})\b/);
	if (!match) throw new Error("Cannot read video dimensions");
	if (+match[1] <= 1920 && +match[2] <= 1080) return;

	// Use the same content identifier as NodeCG's assets:games.
	const hash = createHash("sha1");
	for await (const chunk of fs.createReadStream(input)) hash.update(chunk);
	const output = path.join(cache, hash.digest("hex") + ".mp4");
	if (fs.existsSync(output)) return;

	console.log("Preparing", name);
	const temp = output + "." + process.pid + ".tmp";
	try {
		const result = spawnSync(ffmpeg, [
			"-nostdin", "-loglevel", "error", "-i", input, "-map", "0:v:0", "-map", "0:a:0?",
			"-vf", "scale='if(gt(a,16/9),1920,-2)':'if(gt(a,16/9),-2,1080)'",
			"-c:v", "libx264", "-threads", "4", "-preset", "veryfast", "-crf", "17",
			"-pix_fmt", "yuv420p", "-vsync", "0", "-c:a", "copy", "-movflags", "+faststart",
			"-f", "mp4", temp,
		], { stdio: "inherit", windowsHide: true });
		if (result.status !== 0) throw result.error || new Error("Encoding failed");
		fs.renameSync(temp, output);
	} finally {
		if (fs.existsSync(temp)) fs.unlinkSync(temp);
	}
}

async function main() {
	fs.mkdirSync(cache, { recursive: true });
	for (const name of fs.readdirSync(games).filter(n => /\.mp4$/i.test(n)).sort()) {
		try {
			await prepare(name);
		} catch (error) {
			console.error(name, error.message);
			process.exitCode = 1;
		}
	}
}
main();
