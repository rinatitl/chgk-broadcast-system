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
				activeMedia: {
					id: null,
					fileUrl: null,
					type: null,
				},
			},
			assetsGames: [],
			preparedSums: [],
			assetsMain: [],
			isSynced: false,
			direction: "up",
			playError: "",
			playStats: "",
		};
	},
	watch: {
		"displayState.scoreboardExpanded": {
			handler(isExpanded) {
				this.$nextTick(() => {
					const left = document.querySelector(".half.left");
					const right = document.querySelector(".half.right");
					if (!left || !right) return;

					if (!this.isSynced) {
						gsap.set(right, { xPercent: isExpanded ? 100 : 0 });
						gsap.set(left, { xPercent: isExpanded ? -100 : 0 });
						return;
					}
					if (isExpanded) {
						gsap.to(left, { xPercent: -100, duration: 0.8, ease: "power2.in" });
						gsap.to(right, { xPercent: 100, duration: 0.8, ease: "power2.in" });
					} else {
						gsap.to([left, right], { xPercent: 0, duration: 0.8, ease: "power2.out" });
					}
				});
			},
			immediate: true,
		},
		playingUrl: {
			flush: "post",
			handler(url, oldUrl, onCleanup) {
				this.playError = "";
				this.playStats = "";
				this.lastFrameAt = undefined;
				for (const player of this.$refs.players || []) {
					if (player.getAttribute("src") !== url) continue;
					if (player.currentTime) player.currentTime = 0;
					// Audio can keep advancing currentTime while the picture is frozen.
					let frameId;
					if (player.requestVideoFrameCallback) {
						const droppedAtStart = player.getVideoPlaybackQuality().droppedVideoFrames;
						let previousFrame, maxGap = 0, reported = false;
						this.lastFrameAt = performance.now();
						const frame = (now, metadata) => {
							this.lastFrameAt = performance.now();
							if (!reported) {
								if (previousFrame !== undefined) maxGap = Math.max(maxGap, metadata.expectedDisplayTime - previousFrame);
								previousFrame = metadata.expectedDisplayTime;
								if (metadata.mediaTime >= 4) {
									const dropped = player.getVideoPlaybackQuality().droppedVideoFrames - droppedAtStart;
									this.playStats = ` · ${player.videoWidth}×${player.videoHeight} · за 4 с пропущено ${dropped}, макс. интервал ${Math.round(maxGap)} мс`;
									reported = true;
								}
							}
							frameId = player.requestVideoFrameCallback(frame);
						};
						frameId = player.requestVideoFrameCallback(frame);
					}
					onCleanup(() => {
						if (frameId !== undefined) player.cancelVideoFrameCallback(frameId);
						player.pause();
					});
					player.play().catch(error => {
						if (this.playingUrl === url && error.name !== "AbortError") {
							this.playError = "Не удалось запустить видео (" + error.name + ")";
						}
					});
				}
			},
		},
		"score.experts"(newVal, oldVal) {
			this.direction = newVal > oldVal ? "up" : "down";
		},
		"score.sectors"(newVal, oldVal) {
			this.direction = newVal > oldVal ? "up" : "down";
		},
	},
	methods: {
		onMediaLeave(el, done) {
			const isSwitching = this.displayState.activeMedia.id !== null;

			if (isSwitching) {
				gsap.to(el, {
					opacity: 0,
					duration: 0.5,
					delay: 0,
					ease: "power2.in",
					onComplete: done,
				});
			} else {
				gsap.to(el, {
					opacity: 0,
					duration: 0.3,
					delay: 0.8,
					ease: "power2.in",
					onComplete: done,
				});
			}
		},
		onMediaEnter(el, done) {
			gsap.fromTo(
				el,
				{
					opacity: 0,
				},
				{
					opacity: 1,
					duration: 0.2,
					onComplete: done,
				},
			);
		},
		onVideoFadeEnd(event, url) {
			// До полного исчезновения в эфире должен оставаться последний кадр.
			const player = event.currentTarget;
			if (event.propertyName !== "opacity" || url === this.playingUrl) return;
			if (getComputedStyle(player).opacity === "0" && player.currentTime) player.currentTime = 0;
		},
		onEnded(url) {
			if (url !== this.playingUrl || !this.displayState.isIntroPlaying) return;
			displayStateRep.value.isIntroPlaying = false;
		},
		digitEnter(el, done) {
			// Если еще не синхронизировались — просто показываем цифру мгновенно
			if (!this.isSynced) {
				gsap.set(el, { y: 0, opacity: 1 });
				done();
				return;
			}

			const dist = el.closest("#container").clientHeight;
			const startY = this.direction === "up" ? dist : -dist;

			gsap.fromTo(
				el,
				{ y: startY, opacity: 0 },
				{
					y: 0,
					opacity: 1,
					duration: 0.8,
					ease: "power3.out",
					onComplete: done,
				},
			);
		},

		digitLeave(el, done) {
			// Если не синхронизировались — удаляем старую цифру мгновенно без анимации
			if (!this.isSynced) {
				done();
				return;
			}

			const dist = el.closest("#container").clientHeight;
			const endY = this.direction === "up" ? -dist : dist;

			gsap.to(el, {
				y: endY,
				opacity: 0,
				duration: 0.7,
				ease: "power3.out",
				onComplete: done,
			});
		},
	},
	computed: {
		videoSources() {
			return this.assetsGames.filter(asset =>
				asset.name.startsWith(this.gameState.currentGame + "_") && /^\.(mp4|mov|webm|m4v)$/i.test(asset.ext)
			).map(asset => ({
				original: asset.url,
				src: this.preparedSums.includes(asset.sum)
					? "/chgk-main/prepared/" + asset.sum + ".mp4"
					: asset.url + "?v=" + asset.sum,
			}));
		},
		playingUrl() {
			if (this.displayState.isIntroPlaying) return this.currentIntroUrl;
			const media = this.displayState.activeMedia;
			if (media.type !== "video") return "";
			return this.videoSources.find(video => video.original === media.fileUrl)?.src || media.fileUrl;
		},
		preparedVideos() {
			// Limit simultaneous decoders. Always retain the live clip.
			const urls = [this.currentIntroUrl, ...this.videoSources.map(video => video.src)].filter(Boolean).slice(0, 5);
			// Moving a playing video in the DOM can interrupt decoding.
			if (this.playingUrl && !urls.includes(this.playingUrl)) {
				if (urls.length === 5) urls.pop();
				urls.push(this.playingUrl);
			}
			return urls;
		},
		currentCoverUrl() {
			const name = `${this.gameState.currentTheme}_cover`;
			const asset = this.assetsMain.find((a) => a.name.includes(name));
			return asset ? asset.url : "";
		},
		currentIntroUrl() {
			const name = `${this.gameState.currentTheme}_intro`;
			const asset = this.assetsMain.find((a) => a.name.includes(name));
			return asset ? asset.url : "";
		},
	},
	mounted() {
		const clean = (val) => (val ? JSON.parse(JSON.stringify(val)) : val);

		NodeCG.waitForReplicants(scoreRep, gameStateRep, displayStateRep, assetsGamesRep, assetsMainRep).then(async () => {
			try {
				const response = await fetch("/chgk-main/prepared", { signal: AbortSignal.timeout(1500) });
				if (response.ok) this.preparedSums = await response.json();
			} catch (error) {
				console.warn("Используем исходные видео", error);
			}
			scoreRep.on("change", (newVal) => {
				if (newVal) this.score = clean(newVal);
			});
			gameStateRep.on("change", (newVal) => {
				if (newVal) this.gameState = clean(newVal);
			});
			displayStateRep.on("change", (newVal) => {
				if (newVal) this.displayState = clean(newVal);
				setTimeout(() => {
					this.isSynced = true;
				}, 100);
			});
			assetsGamesRep.on("change", (newVal) => {
				if (newVal) this.assetsGames = clean(newVal) || [];
			});
			assetsMainRep.on("change", (newVal) => {
				if (newVal) this.assetsMain = clean(newVal) || [];
			});
		});
		let previous, time, lastProgress;
		setInterval(() => {
			const players = this.$refs.players || [];
			const live = players.find(p => p.getAttribute("src") === this.playingUrl);
			const ready = players.filter(p => p.readyState >= 3).length;
			let warning = this.playError;
			if (this.displayState.isIntroPlaying && !this.currentIntroUrl) warning = "Нет файла заставки";
			if (live) {
				if (live !== previous || time !== live.currentTime) lastProgress = performance.now();
				time = live.currentTime;
				if (!live.ended && performance.now() - this.lastFrameAt > 4000) {
					warning ||= "Нет новых кадров. Проверьте картинку.";
				}
				if (!live.ended && performance.now() - lastProgress > 3000) warning ||= "Видео остановилось. Верните обложку.";
			}
			previous = live;
			const failed = players.find(p => p.error);
			if (failed) warning ||= "Ошибка видео — " + failed.src.split("/").pop();
			nodecg.sendMessage("graphicsStatus", {
				status: "Графика на связи · готово видео " + ready + " из " + this.preparedVideos.length + this.playStats,
				warning,
			});
		}, 1000);
	},
}).mount("#app");
