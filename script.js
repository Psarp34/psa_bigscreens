(function () {
    const statusEl = document.getElementById('idle');
    const playerEl = document.getElementById('player');

    let ytPlayer = null;
    let apiReady = false;
    let playerReady = false;     // true solo despues de onReady real del reproductor
    let currentVideoId = null;
    let pendingCommand = null;   // buffer: comando en espera de que la API o el reproductor esten listos

    function setStatus(text, show) {
        statusEl.textContent = text;
        statusEl.classList.toggle('hidden', !show);
    }

    function extractVideoId(url) {
        if (!url) return null;
        try {
            const patterns = [
                /(?:youtube\.com\/watch\?v=)([\w-]{11})/,
                /(?:youtu\.be\/)([\w-]{11})/,
                /(?:youtube\.com\/embed\/)([\w-]{11})/,
                /(?:youtube\.com\/shorts\/)([\w-]{11})/,
                /(?:youtube-nocookie\.com\/embed\/)([\w-]{11})/,
            ];
            for (const p of patterns) {
                const m = url.match(p);
                if (m) return m[1];
            }
        } catch (e) {}
        return null;
    }

    setStatus('PSA RP · Cargando reproductor...', true);
    setTimeout(function () {
        if (!apiReady) {
            setStatus('PSA RP · No se pudo cargar la API de YouTube (revisa la conexion)', true);
            console.error('[psa_bigscreens] La API de YouTube (https://www.youtube.com/iframe_api) nunca cargo.');
        }
    }, 8000);

    // Aplica un comando SOLO cuando es 100% seguro llamar metodos del player
    function applyCommand(cmd) {
        if (cmd.videoId === currentVideoId) {
            // Mismo video ya cargado: solo actualizar volumen/estado, no recargar
            ytPlayer.setVolume(cmd.volume || 0);
            if (cmd.playing) ytPlayer.playVideo(); else ytPlayer.pauseVideo();
            return;
        }
        currentVideoId = cmd.videoId;
        setStatus('PSA RP · Cargando video...', true);
        ytPlayer.loadVideoById(cmd.videoId);
        ytPlayer.setVolume(cmd.volume || 0);
        if (!cmd.playing) ytPlayer.pauseVideo();
    }

    function ensurePlayer(videoId, volume, playing) {
        const cmd = { videoId, volume, playing };

        // Si la API global o el reproductor todavia no estan listos, guardamos
        // el ULTIMO comando recibido y salimos. No se llama a ningun metodo
        // del player hasta que onReady haya disparado de verdad.
        if (!apiReady || (ytPlayer && !playerReady)) {
            pendingCommand = cmd;
            return;
        }

        if (!ytPlayer) {
            pendingCommand = cmd; // se aplica en onReady
            setStatus('PSA RP · Conectando con YouTube...', true);
            ytPlayer = new YT.Player('player', {
                videoId: videoId,
                playerVars: {
                    autoplay: 1,
                    controls: 0,
                    disablekb: 1,
                    fs: 0,
                    modestbranding: 1,
                    rel: 0,
                    playsinline: 1,
                    loop: 1,
                    playlist: videoId,
                },
                events: {
                    onReady: function () {
                        playerReady = true;
                        currentVideoId = videoId; // el constructor ya cargo este video
                        if (pendingCommand) {
                            const c = pendingCommand;
                            pendingCommand = null;
                            applyCommand(c);
                        } else {
                            ytPlayer.setVolume(volume || 0);
                            if (playing) ytPlayer.playVideo(); else ytPlayer.pauseVideo();
                        }
                    },
                    onStateChange: function (e) {
                        if (e.data === YT.PlayerState.PLAYING) {
                            setStatus('', false);
                        } else if (e.data === YT.PlayerState.BUFFERING) {
                            setStatus('PSA RP · Cargando video...', true);
                        } else if (e.data === YT.PlayerState.PAUSED) {
                            setStatus('', false);
                        }
                    },
                    onError: function (e) {
                        const messages = {
                            2: 'ID de video invalido.',
                            5: 'Error de reproduccion HTML5.',
                            100: 'Video no encontrado o privado.',
                            101: 'El dueno de este video desactivo la insercion (embed). Prueba con otro video.',
                            150: 'El dueno de este video desactivo la insercion (embed). Prueba con otro video.',
                            153: 'YouTube exige un dominio https real para reproducir (ver README - hay que alojar el reproductor externamente).',
                        };
                        const msg = messages[e.data] || ('Error desconocido (codigo ' + e.data + ').');
                        setStatus('PSA RP · ' + msg, true);
                        console.error('[psa_bigscreens] YouTube error', e.data, msg);
                    },
                },
            });
        } else {
            // Player existe; si ya esta ready, aplicamos ya. Si no, se guardo arriba.
            applyCommand(cmd);
        }
    }

    window.onYouTubeIframeAPIReady = function () {
        apiReady = true;
        console.log('[psa_bigscreens] API de YouTube lista.');
        if (pendingCommand && !ytPlayer) {
            const c = pendingCommand;
            pendingCommand = null;
            ensurePlayer(c.videoId, c.volume, c.playing);
        }
    };

    function handleMessage(data) {
        if (!data || !data.action) return;
        console.log('[psa_bigscreens] mensaje recibido:', data.action, data);

        switch (data.action) {
            case 'load': {
                if (!data.url) {
                    setStatus('PSA RP · Sin senal', true);
                    return;
                }
                const videoId = extractVideoId(data.url);
                if (!videoId) {
                    setStatus('PSA RP · URL de YouTube no reconocida', true);
                    console.error('[psa_bigscreens] No se pudo extraer el ID de video de:', data.url);
                    return;
                }
                ensurePlayer(videoId, data.volume, data.playing);
                break;
            }
            case 'volume': {
                if (ytPlayer && playerReady && ytPlayer.setVolume) {
                    ytPlayer.setVolume(data.volume || 0);
                    if ((data.volume || 0) <= 0) ytPlayer.mute(); else ytPlayer.unMute();
                }
                break;
            }
            case 'play': {
                if (ytPlayer && playerReady) ytPlayer.playVideo();
                break;
            }
            case 'pause': {
                if (ytPlayer && playerReady) ytPlayer.pauseVideo();
                break;
            }
            default:
                break;
        }
    }

    window.addEventListener('message', function (event) {
        let data = event.data;
        if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch (e) { return; }
        }
        handleMessage(data);
    });
})();
