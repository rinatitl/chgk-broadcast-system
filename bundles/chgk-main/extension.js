"use strict";

const fs = require("fs");
const path = require("path");
const express = require("express");
const multer = require("multer");

module.exports = function (nodecg) {
	// Репликант для счета
	nodecg.Replicant("score", {
		defaultValue: { experts: 0, sectors: 0 },
	});

	const gameState = nodecg.Replicant("gameState", {
		defaultValue: {
			currentTheme: "youth", // youth, amateur, corporate, monochrome
			currentGame: "g1",
		},
	});

	const displayState = nodecg.Replicant("displayState", {
		defaultValue: {
			scoreboardExpanded: true,
			isIntroPlaying: false,
			activeMedia: {
				id: null,
				fileUrl: null,
				type: null,
			},
		},
	});

	const gamesDir = path.join(__dirname, "../../assets/chgk-main/games");

	// Keep incomplete uploads out of the directory watched by NodeCG.
	const upload = multer({ dest: path.join(__dirname, "../../logs/uploads") });
	const filePattern = /^(g[1-9]\d*)_(?:(?:[1-4678]|1[0-3])_[qa]|(?:5|9)_[qa]_[1-3])\.(?:jpg|jpeg|png|gif|mp4|webm)$/i;

	const router = express.Router();
	const cache = path.join(__dirname, "../../video-cache");
	const games = nodecg.Replicant("assets:games");
	router.get("/prepared", (req, res) => {
		const sums = (games.value || []).map(asset => asset.sum)
			.filter(sum => /^[a-f0-9]{40}$/.test(sum) && fs.existsSync(path.join(cache, sum + ".mp4")));
		res.set("Cache-Control", "no-store").json(sums);
	});
	router.get("/prepared/:sum.mp4", (req, res) => {
		const { sum } = req.params;
		if (!/^[a-f0-9]{40}$/.test(sum) || !games.value?.some(asset => asset.sum === sum)) {
			return res.sendStatus(404);
		}
		res.sendFile(path.join(cache, sum + ".mp4"));
	});

	function changeFile(req, res, name, previous, sum) {
		const fail = (status, error) => res.status(status).json({ error });
		const match = typeof name === "string" && name.match(filePattern);
		if (!match) return fail(400, "Неверное имя файла.");
		const id = path.parse(name).name;
		if (match[1] !== gameState.value.currentGame) return fail(409, "Текущая игра изменилась.");
		if (displayState.value.activeMedia.id === id) return fail(409, "Сначала снимите материал с эфира.");

		const files = fs.readdirSync(gamesDir).filter(file => path.parse(file).name === id && filePattern.test(file));
		if (previous) {
			const asset = games.value?.find(file => file.base === previous);
			if (!files.includes(previous) || !asset || asset.sum !== sum ||
				!fs.lstatSync(path.join(gamesDir, previous)).isFile()) {
				return fail(409, "Файл изменился. Проверьте ячейку ещё раз.");
			}
		} else if (files.length) {
			return fail(409, "В ячейке уже есть файл. Нажмите на его имя для замены.");
		}

		if (!req.file) {
			fs.unlinkSync(path.join(gamesDir, previous));
		} else {
			const sameFile = previous && previous.toLowerCase() === name.toLowerCase();
			if (!sameFile && files.some(file => file.toLowerCase() === name.toLowerCase())) {
				return fail(409, "Файл этого формата уже существует.");
			}
			const destination = path.join(gamesDir, sameFile ? previous : name);
			fs.renameSync(req.file.path, destination);
			if (previous && !sameFile) {
				try {
					fs.unlinkSync(path.join(gamesDir, previous));
				} catch (error) {
					fs.unlinkSync(destination);
					throw error;
				}
			}
		}
		return res.json({ success: true });
	}

	router.post("/upload-game-file", upload.single("file"), (req, res) => {
		if (!req.file) return res.status(400).json({ error: "Выберите файл." });
		try {
			changeFile(req, res, req.body.customName, req.body.replace, req.body.sum);
		} finally {
			fs.rmSync(req.file.path, { force: true });
		}
	});
	router.delete("/game-file", (req, res) => {
		changeFile(req, res, req.query.name, req.query.name, req.query.sum);
	});
	router.use((error, req, res, next) => {
		nodecg.log.error(error.message);
		res.status(500).json({ error: "Не удалось изменить файл. Проверьте журнал сервера." });
	});

	nodecg.mount("/chgk-main", router);

	nodecg.listenFor("clearGamesFolder", (data, cb) => {
		if (displayState.value.activeMedia.id) return cb?.(new Error("Сначала снимите материал с эфира."));
		if (!fs.existsSync(gamesDir)) {
			console.error(`[CHGK] Ошибка: Путь не найден! Проверь: ${gamesDir}`);
			if (cb && !cb.handled) cb(new Error(`Папка не найдена по пути: ${gamesDir}`));
			return;
		}

		try {
			const files = fs.readdirSync(gamesDir);
			let deletedCount = 0;

			files.forEach((file) => {
				const filePath = path.join(gamesDir, file);
				if (fs.lstatSync(filePath).isFile()) {
					fs.unlinkSync(filePath);
					deletedCount++;
				}
			});

			console.log(`[CHGK] Успешно удалено файлов: ${deletedCount}`);
			if (cb && !cb.handled) cb(null, true);
		} catch (err) {
			console.error(`[CHGK] Критическая ошибка при удалении:`, err);
			if (cb && !cb.handled) cb(err);
		}
	});
};
