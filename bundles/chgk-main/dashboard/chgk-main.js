const { createApp } = Vue;

const scoreRep = nodecg.Replicant("score");
const gameStateRep = nodecg.Replicant("gameState");
const displayStateRep = nodecg.Replicant("displayState");
const assetsGamesRep = nodecg.Replicant("assets:games");
const assetsMainRep = nodecg.Replicant("assets:main");

createApp({
	data() {
		return {
			score: { experts: 0, sectors: 0 },
			gameState: { currentTheme: "youth", currentGame: "g1" },
			displayState: {
				scoreboardExpanded: true,
				isIntroPlaying: false,
				activeMedia: { id: null, fileUrl: null, type: null },
			},
			videoStatus: "",
			videoWarning: "Нет сигнала от графики",
			assetsGames: [],
			assetsMain: [],
			themes: [
				{ id: "youth", label: "МЛ" },
				{ id: "amateur", label: "ЛЛ" },
				// { id: "corporate", label: "КЛ" },
				// { id: "monochrome", label: "ЧБ" },
				{ id: "plekhanov", label: "ПКЗ" },
			],
			showMaterials: false,
			busy: false,
			uploadStatus: "",
			uploadError: false,
			activeUpload: null,
			gameIds: ["g1"],
		};
	},
	computed: {
		availableGames() {
			const games = new Set([...this.gameIds, this.gameState.currentGame]);
			for (const file of this.assetsGames) {
				const match = file.name.match(/^(g[1-9]\d*)_/);
				if (match) games.add(match[1]);
			}
			return [...games].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
		},
		nextGame() {
			return "g" + (Number(this.availableGames.at(-1).slice(1)) + 1);
		},
		materialRows() {
			const rows = [];
			const game = this.gameState.currentGame;
			for (let n = 1; n <= 13; n++) {
				const special = n === 5 ? "Блиц" : n === 9 ? "Суперблиц" : "";
				for (const step of special ? [1, 2, 3] : [null]) {
					const label = special ? special + " " + step : String(n);
					const slots = ["q", "a"].map(type => {
						const id = this.assetId(n, type, step);
						return {
							id, game,
							label: "Игра " + game.slice(1) + " · " + (special ? label : "Сектор " + n) + " · " + (type === "q" ? "Вопрос" : "Ответ"),
							files: this.assetsGames.filter(file => file.name === id),
							live: this.displayState.activeMedia.id === id,
						};
					});
					rows.push({ label, slots });
				}
			}
			return rows;
		},
	},
	methods: {
		setTheme(themeId) {
			gameStateRep.value.currentTheme = themeId;
		},
		canRemoveGame(game) {
			if (game === "g1" || this.assetsGames.some(file => file.name.startsWith(game + "_"))) return false;
			return game !== this.gameState.currentGame ||
				!(this.score.experts || this.score.sectors || this.displayState.activeMedia.id || this.displayState.isIntroPlaying);
		},
		removeGame(game) {
			if (this.busy || !this.canRemoveGame(game)) return;
			const current = game === this.gameState.currentGame;
			const fallback = this.availableGames[this.availableGames.indexOf(game) - 1];
			const message = "Удалить пустую игру " + game.slice(1) + "?" +
				(current ? " Откроется игра " + fallback.slice(1) + "." : "");
			if (!confirm(message)) return;
			this.gameIds = this.gameIds.filter(id => id !== game);
			if (current) {
				this.uploadStatus = "";
				gameStateRep.value.currentGame = fallback;
			}
		},
		selectGame(gameId) {
			if (this.busy || gameId === this.gameState.currentGame) return;
			if ((this.score.experts || this.score.sectors || this.displayState.activeMedia.id || this.displayState.isIntroPlaying)
				&& !confirm("Перейти к игре " + gameId.slice(1) + "? Счёт обнулится, текущий показ завершится.")) return;
			if (gameId === this.nextGame) this.showMaterials = true;
			this.gameIds = [...this.availableGames, gameId];
			this.uploadStatus = "";
			displayStateRep.value.isIntroPlaying = false;
			displayStateRep.value.activeMedia = { id: null, fileUrl: null, type: null };
			displayStateRep.value.scoreboardExpanded = true;
			scoreRep.value = { experts: 0, sectors: 0 };

			gameStateRep.value.currentGame = gameId;
		},
		confirmClearAllGames() {
			if (confirm("Вы уверены, что хотите УДАЛИТЬ ВСЕ загруженные файлы игр? Это действие необратимо.")) {
				if (confirm("Точно? Папка 'games' будет полностью очищена.")) {
					this.executeClearFolder();
				}
			}
		},
		executeClearFolder() {
			nodecg.sendMessage("clearGamesFolder", (error, success) => {
				if (error) {
					alert("Ошибка при очистке: " + error.message);
					return;
				}
				if (success) {
					this.gameIds = ["g1"];
					this.uploadStatus = "";
					alert("Папка очищена. Система готова к новому эфиру!");
				}
			});
		},
		addScore(side, delta) {
			const currentScore = scoreRep.value[side];
			const newScore = currentScore + delta;
			const validatedScore = Math.max(0, Math.min(6, newScore));
			if (validatedScore !== currentScore) {
				scoreRep.value[side] = validatedScore;
			} else {
				console.log(`Лимит достигнут: счет ${side} не может быть ${newScore}`);
			}
		},
		resetScore() {
			if (confirm("Вы точно хотите ОБНУЛИТЬ счет текущей игры?")) {
				scoreRep.value = { experts: 0, sectors: 0 };
			}
		},
		toggleScoreboard() {
			this.displayState.scoreboardExpanded = !this.displayState.scoreboardExpanded;
			displayStateRep.value.scoreboardExpanded = this.displayState.scoreboardExpanded;
		},
		playIntro() {
			displayStateRep.value.activeMedia = { id: null, fileUrl: null, type: null };
			displayStateRep.value.scoreboardExpanded = true;
			displayStateRep.value.isIntroPlaying = true;
		},
		forceReset() {
			displayStateRep.value.scoreboardExpanded = true;
			displayStateRep.value.isIntroPlaying = false;
			displayStateRep.value.activeMedia = { id: null, fileUrl: null, type: null };
		},

		// --- МЕТОДЫ РАБОТЫ С МЕДИА (Формат: g1_5_q) ---

		assetId(sector, type, step) {
			return [this.gameState.currentGame, sector, type, step].filter(Boolean).join("_");
		},
		hasGameAsset(sector, type, step) {
			return Boolean(this.getGameAsset(sector, type, step));
		},
		getButtonClass(sector, type, subIndex = null) {
			if (!this.gameState || !this.gameState.currentGame) return "btn-outline-secondary";

			const assetId = this.assetId(sector, type, subIndex);
			const exists = this.hasGameAsset(sector, type, subIndex);

			if (!exists) return "btn-outline-secondary";

			const isActive = this.displayState.activeMedia && this.displayState.activeMedia.id === assetId;
			if (isActive) return "btn-danger text-white";

			return type === "q" ? "btn-dark" : "btn-warning";
		},
		getGameAsset(sector, type, subIndex = null) {
			const searchName = this.assetId(sector, type, subIndex);
			return this.assetsGames.find((file) => file.name === searchName);
		},
		handleMediaClick(sector, type, subIndex = null) {
			const asset = this.getGameAsset(sector, type, subIndex);
			if (!asset) return;

			const currentActive = this.displayState.activeMedia;
			if (currentActive && currentActive.id === asset.name) {
				this.clearMedia();
			} else {
				const video = /^\.(mp4|mov|webm|m4v)$/i.test(asset.ext);
				displayStateRep.value.activeMedia = {
					id: asset.name,
					fileUrl: video ? asset.url : asset.url + "?v=" + asset.sum,
					type: video ? "video" : "image",
				};
				displayStateRep.value.scoreboardExpanded = true;
			}
		},
		clearMedia() {
			displayStateRep.value.activeMedia = { id: null, fileUrl: null, type: null };
			displayStateRep.value.scoreboardExpanded = false;
		},

		// --- МЕТОДЫ ЗАГРУЗЧИКА ---
		triggerUpload(slot, asset = null) {
			this.activeUpload = { slot, asset };
			this.$refs.gridFileInput.click();
		},
		async handleGridUpload(event) {
			const file = event.target.files[0];
			event.target.value = "";
			if (!file) return;
			const { slot, asset } = this.activeUpload;
			const ext = file.name.match(/\.(png|jpe?g|gif|mp4|webm)$/i)?.[0].toLowerCase();
			if (!ext) return this.showError("Выберите JPG, PNG, GIF, MP4 или WebM.");
			if (asset && !confirm(slot.label + "\nЗаменить " + asset.base + " на " + file.name + "?")) return;
			const body = new FormData();
			body.append("customName", slot.id + ext);
			if (asset) {
				body.append("replace", asset.base);
				body.append("sum", asset.sum);
			}
			body.append("file", file);
			await this.changeFile(slot, "/chgk-main/upload-game-file", { method: "POST", body }, "Файл загружен");
		},
		async deleteFile(slot, asset) {
			if (!confirm(slot.label + "\nУдалить файл " + asset.base + "? Это действие необратимо.")) return;
			const query = new URLSearchParams({ name: asset.base, sum: asset.sum });
			await this.changeFile(slot, "/chgk-main/game-file?" + query, { method: "DELETE" }, "Файл удалён");
		},
		showError(message) {
			this.uploadError = true;
			this.uploadStatus = message;
		},
		async changeFile(slot, url, options, success) {
			if (this.busy) return;
			if (slot.game !== gameStateRep.value.currentGame) return this.showError("Игра изменилась. Выберите ячейку заново.");
			this.busy = true;
			this.uploadError = false;
			this.uploadStatus = slot.label + " · Обработка…";
			try {
				const response = await fetch(url, options);
				if (!response.ok) throw new Error((await response.json()).error);
				this.uploadStatus = slot.label + " · " + success;
			} catch (error) {
				this.showError(slot.label + " · " + (error.message || "Не удалось изменить файл"));
			} finally {
				this.busy = false;
			}
		},
	},
	mounted() {
		let timeout;
		nodecg.listenFor("graphicsStatus", ({ status, warning }) => {
			this.videoStatus = status;
			this.videoWarning = warning;
			clearTimeout(timeout);
			timeout = setTimeout(() => { this.videoWarning = "Графика не отвечает. Проверьте окно вывода."; }, 5000);
		});
		const clean = (val) => (val ? JSON.parse(JSON.stringify(val)) : val);
		NodeCG.waitForReplicants(scoreRep, gameStateRep, displayStateRep, assetsMainRep, assetsGamesRep).then(() => {
			scoreRep.on("change", (newVal) => {
				if (newVal) this.score = clean(newVal);
			});
			gameStateRep.on("change", (newVal) => {
				if (newVal) this.gameState = clean(newVal);
			});
			displayStateRep.on("change", (newVal) => {
				if (newVal) this.displayState = clean(newVal);
			});
			assetsMainRep.on("change", (newVal) => {
				if (newVal) this.assetsMain = clean(newVal) || [];
			});
			assetsGamesRep.on("change", (newVal) => {
				if (newVal) this.assetsGames = clean(newVal) || [];
			});
		});
	},
}).mount("#app");
