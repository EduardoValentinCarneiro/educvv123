(function () {
  'use strict';

  const FPS_DOM_UPDATE_INTERVAL = 250;
  const FRAME_HISTORY_LIMIT = 120;
  const HZ_IGNORED_FRAMES = 12;
  const HZ_SAMPLE_COUNT = 96;
  const LATENCY_SAMPLE_COUNT = 5;
  const LATENCY_SAMPLE_DELAY = 250;
  const LATENCY_REQUEST_TIMEOUT = 8000;
  const MAX_DPI_VALUE = 100000;
  const COMMON_REFRESH_RATES = [60, 75, 90, 120, 144, 165, 240];

  const state = {
    stopwatch: { elapsed: 0, lastLap: 0, rafId: null, startedAt: null },
    countdown: { endAt: null, mode: 'idle', rafId: null, remaining: 0 },
    fps: { active: false, chartSamples: [], id: 0, rafId: null },
    refresh: { active: false, id: 0, rafId: null },
    latency: { active: false, controller: null, id: 0 },
  };

  const elements = {};

  function query(selector) {
    return document.querySelector(selector);
  }

  function setText(element, value) {
    if (element) element.textContent = value;
  }

  function setStatus(element, message, tone) {
    setText(element, message);
    if (element) element.dataset.tone = tone || 'default';
  }

  function pad(value, length) {
    return String(value).padStart(length, '0');
  }

  function formatElapsed(milliseconds) {
    const total = Math.max(0, Math.floor(milliseconds));
    const hours = Math.floor(total / 3600000);
    const minutes = Math.floor((total % 3600000) / 60000);
    const seconds = Math.floor((total % 60000) / 1000);
    const remainder = total % 1000;
    const hourPrefix = hours ? `${pad(hours, 2)}:` : '';
    return `${hourPrefix}${pad(minutes, 2)}:${pad(seconds, 2)}.${pad(remainder, 3)}`;
  }

  function formatCountdown(milliseconds) {
    const totalSeconds = Math.ceil(Math.max(0, milliseconds) / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return hours ? `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}` : `${pad(minutes, 2)}:${pad(seconds, 2)}`;
  }

  function formatNumber(value, maximumFractionDigits) {
    if (!Number.isFinite(value)) return '—';
    return new Intl.NumberFormat('pt-BR', {
      maximumFractionDigits: maximumFractionDigits === undefined ? 1 : maximumFractionDigits,
      minimumFractionDigits: 0,
    }).format(value);
  }

  function average(values) {
    return values.length ? values.reduce((total, value) => total + value, 0) / values.length : 0;
  }

  function median(values) {
    if (!values.length) return 0;
    const ordered = values.slice().sort((first, second) => first - second);
    const middle = Math.floor(ordered.length / 2);
    return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
  }

  function cancelFrame(id) {
    if (id !== null) window.cancelAnimationFrame(id);
  }

  function getStopwatchElapsed() {
    if (state.stopwatch.startedAt === null) return state.stopwatch.elapsed;
    return state.stopwatch.elapsed + (performance.now() - state.stopwatch.startedAt);
  }

  function updateStopwatchControls() {
    const isRunning = state.stopwatch.startedAt !== null;
    const hasElapsed = state.stopwatch.elapsed > 0;
    elements.stopwatchStart.textContent = hasElapsed && !isRunning ? '▶ Continuar' : '▶ Iniciar';
    elements.stopwatchPause.disabled = !isRunning;
    elements.stopwatchLap.disabled = !isRunning;
  }

  function renderStopwatch() {
    setText(elements.stopwatchDisplay, formatElapsed(getStopwatchElapsed()));
  }

  function tickStopwatch() {
    if (state.stopwatch.startedAt === null) return;
    renderStopwatch();
    state.stopwatch.rafId = window.requestAnimationFrame(tickStopwatch);
  }

  function startStopwatch() {
    if (state.stopwatch.startedAt !== null) return;
    state.stopwatch.startedAt = performance.now();
    setStatus(elements.stopwatchStatus, 'Cronômetro em andamento.', 'running');
    updateStopwatchControls();
    cancelFrame(state.stopwatch.rafId);
    state.stopwatch.rafId = window.requestAnimationFrame(tickStopwatch);
  }

  function pauseStopwatch() {
    if (state.stopwatch.startedAt === null) return;
    state.stopwatch.elapsed = getStopwatchElapsed();
    state.stopwatch.startedAt = null;
    cancelFrame(state.stopwatch.rafId);
    state.stopwatch.rafId = null;
    renderStopwatch();
    setStatus(elements.stopwatchStatus, 'Cronômetro pausado.', 'default');
    updateStopwatchControls();
  }

  function renderLaps() {
    const fragment = document.createDocumentFragment();
    state.stopwatch.laps.forEach((lap, index) => {
      const item = document.createElement('li');
      const label = document.createElement('strong');
      const interval = document.createElement('span');
      const total = document.createElement('span');
      label.textContent = `Volta ${index + 1}`;
      interval.textContent = formatElapsed(lap.interval);
      total.textContent = `Total: ${formatElapsed(lap.total)}`;
      item.append(label, interval, total);
      fragment.appendChild(item);
    });
    elements.stopwatchLaps.replaceChildren(fragment);
  }

  function addStopwatchLap() {
    if (state.stopwatch.startedAt === null) return;
    const total = getStopwatchElapsed();
    const interval = total - state.stopwatch.lastLap;
    state.stopwatch.lastLap = total;
    state.stopwatch.laps.push({ interval, total });
    renderLaps();
    setStatus(elements.stopwatchStatus, `Volta ${state.stopwatch.laps.length} registrada.`, 'success');
  }

  function resetStopwatch() {
    cancelFrame(state.stopwatch.rafId);
    state.stopwatch.rafId = null;
    state.stopwatch.elapsed = 0;
    state.stopwatch.lastLap = 0;
    state.stopwatch.startedAt = null;
    state.stopwatch.laps = [];
    renderStopwatch();
    renderLaps();
    setStatus(elements.stopwatchStatus, 'Cronômetro zerado.', 'default');
    updateStopwatchControls();
  }

  function readCountdownDuration() {
    const values = [
      Number(elements.countdownHours.value),
      Number(elements.countdownMinutes.value),
      Number(elements.countdownSeconds.value),
    ];
    const limits = [23, 59, 59];
    if (values.some((value, index) => !Number.isInteger(value) || value < 0 || value > limits[index])) return null;
    const duration = ((values[0] * 3600) + (values[1] * 60) + values[2]) * 1000;
    return duration > 0 ? duration : null;
  }

  function syncCountdownDisplayFromInputs() {
    if (state.countdown.mode !== 'idle' && state.countdown.mode !== 'complete') return;
    const duration = readCountdownDuration();
    state.countdown.remaining = duration || 0;
    setText(elements.countdownDisplay, formatCountdown(state.countdown.remaining));
  }

  function getCountdownRemaining() {
    if (state.countdown.mode !== 'running' || state.countdown.endAt === null) return state.countdown.remaining;
    return Math.max(0, state.countdown.endAt - Date.now());
  }

  function updateCountdownControls() {
    const isRunning = state.countdown.mode === 'running';
    const isPaused = state.countdown.mode === 'paused';
    const isActive = isRunning || isPaused;
    [elements.countdownHours, elements.countdownMinutes, elements.countdownSeconds].forEach((input) => {
      input.disabled = isActive;
    });
    document.querySelectorAll('[data-countdown-preset]').forEach((button) => {
      button.disabled = isActive;
    });
    elements.countdownStart.hidden = isPaused;
    elements.countdownStart.disabled = isRunning;
    elements.countdownPause.hidden = !isRunning;
    elements.countdownPause.disabled = !isRunning;
    elements.countdownResume.hidden = !isPaused;
    elements.countdownCancel.disabled = !isActive;
  }

  function finishCountdown() {
    cancelFrame(state.countdown.rafId);
    state.countdown.rafId = null;
    state.countdown.endAt = null;
    state.countdown.remaining = 0;
    state.countdown.mode = 'complete';
    setText(elements.countdownDisplay, '00:00');
    setStatus(elements.countdownStatus, 'Tempo encerrado!', 'success');
    updateCountdownControls();
  }

  function tickCountdown() {
    if (state.countdown.mode !== 'running') return;
    state.countdown.remaining = getCountdownRemaining();
    setText(elements.countdownDisplay, formatCountdown(state.countdown.remaining));
    if (state.countdown.remaining <= 0) {
      finishCountdown();
      return;
    }
    state.countdown.rafId = window.requestAnimationFrame(tickCountdown);
  }

  function startCountdown() {
    if (state.countdown.mode === 'running') return;
    const duration = readCountdownDuration();
    if (!duration) {
      setStatus(elements.countdownStatus, 'Defina um tempo válido maior que zero.', 'error');
      return;
    }
    state.countdown.remaining = duration;
    state.countdown.endAt = Date.now() + duration;
    state.countdown.mode = 'running';
    setStatus(elements.countdownStatus, 'Timer regressivo em andamento.', 'running');
    updateCountdownControls();
    cancelFrame(state.countdown.rafId);
    state.countdown.rafId = window.requestAnimationFrame(tickCountdown);
  }

  function pauseCountdown() {
    if (state.countdown.mode !== 'running') return;
    state.countdown.remaining = getCountdownRemaining();
    state.countdown.endAt = null;
    state.countdown.mode = 'paused';
    cancelFrame(state.countdown.rafId);
    state.countdown.rafId = null;
    setText(elements.countdownDisplay, formatCountdown(state.countdown.remaining));
    setStatus(elements.countdownStatus, 'Timer regressivo pausado.', 'default');
    updateCountdownControls();
  }

  function resumeCountdown() {
    if (state.countdown.mode !== 'paused' || state.countdown.remaining <= 0) return;
    state.countdown.endAt = Date.now() + state.countdown.remaining;
    state.countdown.mode = 'running';
    setStatus(elements.countdownStatus, 'Timer regressivo retomado.', 'running');
    updateCountdownControls();
    state.countdown.rafId = window.requestAnimationFrame(tickCountdown);
  }

  function cancelCountdown() {
    cancelFrame(state.countdown.rafId);
    state.countdown.rafId = null;
    state.countdown.endAt = null;
    state.countdown.mode = 'idle';
    syncCountdownDisplayFromInputs();
    setStatus(elements.countdownStatus, 'Timer regressivo cancelado.', 'default');
    updateCountdownControls();
  }

  function applyCountdownPreset(seconds) {
    if (state.countdown.mode === 'running' || state.countdown.mode === 'paused') return;
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const remainingSeconds = seconds % 60;
    elements.countdownHours.value = String(hours);
    elements.countdownMinutes.value = String(minutes);
    elements.countdownSeconds.value = String(remainingSeconds);
    state.countdown.mode = 'idle';
    syncCountdownDisplayFromInputs();
    setStatus(elements.countdownStatus, `Preset de ${formatCountdown(seconds * 1000)} selecionado.`, 'default');
  }

  function resizeFrameChart() {
    const canvas = elements.frameChart;
    const rectangle = canvas.getBoundingClientRect();
    const cssWidth = Math.max(1, Math.round(rectangle.width || 760));
    const cssHeight = Math.max(1, Math.round(rectangle.height || 180));
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const pixelWidth = Math.round(cssWidth * ratio);
    const pixelHeight = Math.round(cssHeight * ratio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    return { context: canvas.getContext('2d'), cssHeight, cssWidth, ratio };
  }

  function drawFrameChart(samples, progress) {
    const { context, cssHeight, cssWidth, ratio } = resizeFrameChart();
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, cssWidth, cssHeight);
    context.fillStyle = '#07111f';
    context.fillRect(0, 0, cssWidth, cssHeight);
    context.strokeStyle = 'rgba(185, 215, 255, .16)';
    context.lineWidth = 1;
    for (let line = 1; line <= 3; line += 1) {
      const y = Math.round((cssHeight / 4) * line) + .5;
      context.beginPath();
      context.moveTo(0, y);
      context.lineTo(cssWidth, y);
      context.stroke();
    }

    if (!samples.length) {
      context.fillStyle = '#c5d8f4';
      context.font = '600 14px system-ui, sans-serif';
      context.textAlign = 'center';
      context.fillText('Aguardando amostras de frames…', cssWidth / 2, cssHeight / 2);
      return;
    }

    const ceiling = Math.max(25, Math.max(...samples) * 1.12);
    const floor = Math.min(0, Math.min(...samples) * .65);
    const range = Math.max(1, ceiling - floor);
    context.strokeStyle = '#67d6ff';
    context.lineWidth = 2;
    context.lineJoin = 'round';
    context.beginPath();
    samples.forEach((sample, index) => {
      const x = samples.length === 1 ? 0 : (index / (samples.length - 1)) * cssWidth;
      const y = cssHeight - ((sample - floor) / range) * cssHeight;
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    });
    context.stroke();

    const markerX = Math.min(cssWidth - 5, Math.max(5, (progress || 0) * cssWidth));
    context.fillStyle = '#ffbd59';
    context.beginPath();
    context.arc(markerX, 10, 4, 0, Math.PI * 2);
    context.fill();
  }

  function calculateFpsStats(samples) {
    if (!samples.length) return null;
    const frameTime = average(samples);
    const fpsValues = samples.map((sample) => 1000 / sample);
    return {
      average: 1000 / frameTime,
      frameTime,
      maximum: Math.max(...fpsValues),
      minimum: Math.min(...fpsValues),
    };
  }

  function renderFpsStats(samples, current) {
    const stats = calculateFpsStats(samples);
    setText(elements.fpsCurrent, current ? `${formatNumber(current)} FPS` : '—');
    setText(elements.fpsAverage, stats ? `${formatNumber(stats.average)} FPS` : '—');
    setText(elements.fpsMinimum, stats ? `${formatNumber(stats.minimum)} FPS` : '—');
    setText(elements.fpsMaximum, stats ? `${formatNumber(stats.maximum)} FPS` : '—');
    setText(elements.frameTime, stats ? `${formatNumber(stats.frameTime, 2)} ms` : '—');
    return stats;
  }

  function updateFpsControls() {
    elements.fpsStart.disabled = state.fps.active;
    elements.fpsRetry.disabled = state.fps.active;
    elements.fpsDuration.disabled = state.fps.active;
  }

  function cancelFpsTest(message) {
    if (!state.fps.active) return;
    state.fps.active = false;
    cancelFrame(state.fps.rafId);
    state.fps.rafId = null;
    updateFpsControls();
    if (message) setStatus(elements.fpsStatus, message, 'default');
  }

  function startFpsTest() {
    if (state.fps.active) return;
    const duration = Number(elements.fpsDuration.value) * 1000;
    state.fps.id += 1;
    const testId = state.fps.id;
    const test = { current: 0, last: null, lastDomUpdate: 0, samples: [], startedAt: null };
    state.fps.active = true;
    state.fps.chartSamples = [];
    renderFpsStats([], 0);
    drawFrameChart([], 0);
    setStatus(elements.fpsStatus, `Teste de FPS em andamento por ${formatNumber(duration / 1000, 0)} segundos…`, 'running');
    updateFpsControls();

    function frame(timestamp) {
      if (!state.fps.active || testId !== state.fps.id) return;
      if (test.startedAt === null) {
        test.startedAt = timestamp;
        test.last = timestamp;
        test.lastDomUpdate = timestamp;
        state.fps.rafId = window.requestAnimationFrame(frame);
        return;
      }

      const delta = timestamp - test.last;
      test.last = timestamp;
      if (delta > 0 && delta < 1000) {
        test.current = 1000 / delta;
        test.samples.push(delta);
        state.fps.chartSamples.push(delta);
        if (state.fps.chartSamples.length > FRAME_HISTORY_LIMIT) state.fps.chartSamples.shift();
      }

      const elapsed = timestamp - test.startedAt;
      if (timestamp - test.lastDomUpdate >= FPS_DOM_UPDATE_INTERVAL) {
        renderFpsStats(test.samples, test.current);
        drawFrameChart(state.fps.chartSamples, Math.min(1, elapsed / duration));
        test.lastDomUpdate = timestamp;
      }

      if (elapsed >= duration) {
        state.fps.active = false;
        state.fps.rafId = null;
        const stats = renderFpsStats(test.samples, test.current);
        drawFrameChart(state.fps.chartSamples, 1);
        setStatus(
          elements.fpsStatus,
          stats ? `Teste concluído. Média observada: ${formatNumber(stats.average)} FPS.` : 'Não houve amostras suficientes para concluir o teste.',
          stats ? 'success' : 'error'
        );
        updateFpsControls();
        return;
      }
      state.fps.rafId = window.requestAnimationFrame(frame);
    }

    state.fps.rafId = window.requestAnimationFrame(frame);
  }

  function updateRefreshControls() {
    elements.refreshStart.disabled = state.refresh.active;
    elements.refreshRetry.disabled = state.refresh.active;
  }

  function cancelRefreshEstimate(message) {
    if (!state.refresh.active) return;
    state.refresh.active = false;
    cancelFrame(state.refresh.rafId);
    state.refresh.rafId = null;
    updateRefreshControls();
    if (message) setStatus(elements.refreshStatus, message, 'default');
  }

  function formatEstimatedRefresh(rawRate) {
    const nearest = COMMON_REFRESH_RATES.reduce((current, candidate) => (
      Math.abs(candidate - rawRate) < Math.abs(current - rawRate) ? candidate : current
    ));
    const tolerance = Math.max(2, nearest * .035);
    return Math.abs(nearest - rawRate) <= tolerance ? nearest : Math.round(rawRate * 10) / 10;
  }

  function startRefreshEstimate() {
    if (state.refresh.active) return;
    state.refresh.id += 1;
    const estimateId = state.refresh.id;
    const samples = [];
    let lastTimestamp = null;
    let ignoredFrames = 0;
    state.refresh.active = true;
    setText(elements.refreshRate, 'Estimando…');
    setText(elements.refreshFrameTime, '—');
    setText(elements.refreshSamples, '—');
    setStatus(elements.refreshStatus, 'Coletando amostras de frames…', 'running');
    updateRefreshControls();

    function frame(timestamp) {
      if (!state.refresh.active || estimateId !== state.refresh.id) return;
      if (lastTimestamp !== null) {
        const delta = timestamp - lastTimestamp;
        if (ignoredFrames < HZ_IGNORED_FRAMES) ignoredFrames += 1;
        else if (delta > 0 && delta < 1000) samples.push(delta);
      }
      lastTimestamp = timestamp;

      if (samples.length >= HZ_SAMPLE_COUNT) {
        state.refresh.active = false;
        state.refresh.rafId = null;
        const frameTime = median(samples);
        const rawRate = 1000 / frameTime;
        const estimatedRate = formatEstimatedRefresh(rawRate);
        setText(elements.refreshRate, `≈ ${formatNumber(estimatedRate, 1)} Hz`);
        setText(elements.refreshFrameTime, `${formatNumber(frameTime, 2)} ms`);
        setText(elements.refreshSamples, String(samples.length));
        setStatus(elements.refreshStatus, 'Estimativa concluída a partir de frames observados pelo navegador.', 'success');
        updateRefreshControls();
        return;
      }

      state.refresh.rafId = window.requestAnimationFrame(frame);
    }

    state.refresh.rafId = window.requestAnimationFrame(frame);
  }

  function updateDisplayInfo() {
    const currentScreen = window.screen;
    const available = currentScreen && Number.isFinite(currentScreen.availWidth) && Number.isFinite(currentScreen.availHeight)
      ? `${currentScreen.availWidth} × ${currentScreen.availHeight} px`
      : 'Indisponível';
    const orientation = currentScreen && currentScreen.orientation && currentScreen.orientation.type
      ? currentScreen.orientation.type
      : window.matchMedia('(orientation: landscape)').matches ? 'paisagem' : 'retrato';
    setText(elements.screenAvailable, available);
    setText(elements.screenViewport, `${window.innerWidth} × ${window.innerHeight} px`);
    setText(elements.screenDpr, formatNumber(window.devicePixelRatio || 1, 2));
    setText(elements.screenOrientation, orientation);
    drawFrameChart(state.fps.chartSamples, state.fps.active ? .5 : 0);
  }

  function readPositiveInput(input) {
    const value = Number(input.value);
    if (!Number.isFinite(value) || value <= 0) return { error: 'Use somente valores positivos maiores que zero.' };
    if (value > MAX_DPI_VALUE) return { error: `Use valores menores ou iguais a ${formatNumber(MAX_DPI_VALUE, 0)}.` };
    return { value };
  }

  function updateSensitivity() {
    const currentDpi = readPositiveInput(elements.currentDpi);
    const newDpi = readPositiveInput(elements.newDpi);
    const currentSensitivity = readPositiveInput(elements.currentSensitivity);
    const invalid = [currentDpi, newDpi, currentSensitivity].find((entry) => entry.error);
    if (invalid) {
      setText(elements.sensitivityResult, '—');
      setText(elements.currentEdpi, '—');
      setText(elements.newEdpi, '—');
      setStatus(elements.sensitivityStatus, invalid.error, 'error');
      return;
    }

    const newSensitivity = currentSensitivity.value * currentDpi.value / newDpi.value;
    const currentEdpi = currentDpi.value * currentSensitivity.value;
    const newEdpi = newDpi.value * newSensitivity;
    setText(elements.sensitivityResult, formatNumber(newSensitivity, 6));
    setText(elements.currentEdpi, formatNumber(currentEdpi, 4));
    setText(elements.newEdpi, formatNumber(newEdpi, 4));
    setStatus(elements.sensitivityStatus, 'A fórmula usada é: sensibilidade atual × DPI atual ÷ novo DPI.', 'success');
  }

  function getConnectionInformation() {
    return navigator.connection || navigator.mozConnection || navigator.webkitConnection || null;
  }

  function updateConnectionInformation() {
    const isOnline = navigator.onLine !== false;
    elements.onlineStatus.dataset.state = isOnline ? 'online' : 'offline';
    setText(elements.onlineStatus, isOnline ? '● Online — indicador do navegador' : '● Offline — indicador do navegador');
    const connection = getConnectionInformation();
    if (!connection) {
      setText(elements.connectionType, 'Indisponível');
      setText(elements.connectionDownlink, 'Indisponível');
      setText(elements.connectionRtt, 'Indisponível');
      setText(elements.connectionSaveData, 'Indisponível');
      setText(elements.connectionNote, 'Esta informação não é disponibilizada por este navegador. O estado Online/Offline também é apenas um indicador.');
      return;
    }

    setText(elements.connectionType, connection.effectiveType || 'Não informado');
    setText(elements.connectionDownlink, Number.isFinite(connection.downlink) ? `${formatNumber(connection.downlink, 1)} Mbps` : 'Não informado');
    setText(elements.connectionRtt, Number.isFinite(connection.rtt) ? `${formatNumber(connection.rtt, 0)} ms` : 'Não informado');
    setText(elements.connectionSaveData, connection.saveData ? 'Ativado' : 'Desativado');
    setText(elements.connectionNote, 'Estimativas fornecidas pelo navegador; não representam garantia de velocidade, estabilidade ou latência em jogos.');
  }

  function updateLatencyControls() {
    elements.latencyStart.disabled = state.latency.active;
    elements.latencyRetry.disabled = state.latency.active;
  }

  function abortLatencyTest(message) {
    if (!state.latency.active) return;
    state.latency.controller?.abort();
    state.latency.active = false;
    state.latency.controller = null;
    updateLatencyControls();
    if (message) setStatus(elements.latencyStatus, message, 'default');
  }

  function waitBetweenLatencySamples(signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new DOMException('Aborted', 'AbortError'));
        return;
      }
      const timer = window.setTimeout(cleanupAndResolve, LATENCY_SAMPLE_DELAY);
      function cleanupAndResolve() {
        signal.removeEventListener('abort', cleanupAndReject);
        resolve();
      }
      function cleanupAndReject() {
        window.clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      }
      signal.addEventListener('abort', cleanupAndReject, { once: true });
    });
  }

  function formatLatency(value) {
    return Number.isFinite(value) ? `${formatNumber(value, 1)} ms` : '—';
  }

  async function measureLatencyRequest(target, parentSignal) {
    const requestController = new AbortController();
    let timedOut = false;
    const abortFromParent = () => requestController.abort();
    parentSignal.addEventListener('abort', abortFromParent, { once: true });
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      requestController.abort();
    }, LATENCY_REQUEST_TIMEOUT);

    try {
      const startedAt = performance.now();
      const response = await fetch(target.href, {
        cache: 'no-store',
        credentials: 'omit',
        method: 'GET',
        signal: requestController.signal,
      });
      if (!response.ok) throw new Error('http-response-error');
      await response.arrayBuffer();
      return performance.now() - startedAt;
    } catch (error) {
      if (timedOut) throw new Error('latency-timeout');
      throw error;
    } finally {
      window.clearTimeout(timeoutId);
      parentSignal.removeEventListener('abort', abortFromParent);
    }
  }

  async function startLatencyTest() {
    if (state.latency.active) return;
    if (navigator.onLine === false) {
      setText(elements.latencyMain, 'Teste indisponível offline');
      setStatus(elements.latencyStatus, 'O navegador indica que você está offline. Reconecte-se e tente novamente.', 'error');
      return;
    }

    state.latency.id += 1;
    const testId = state.latency.id;
    const controller = new AbortController();
    const samples = [];
    state.latency.active = true;
    state.latency.controller = controller;
    updateLatencyControls();
    setText(elements.latencyMain, 'Testando…');
    setText(elements.latencyMinimum, '—');
    setText(elements.latencyAverage, '—');
    setText(elements.latencyMaximum, '—');
    setText(elements.latencyJitter, '—');
    setStatus(elements.latencyStatus, `Coletando ${LATENCY_SAMPLE_COUNT} amostras HTTP pequenas…`, 'running');

    try {
      for (let sampleIndex = 0; sampleIndex < LATENCY_SAMPLE_COUNT; sampleIndex += 1) {
        if (!state.latency.active || testId !== state.latency.id) return;
        const target = new URL('robots.txt', window.location.href);
        target.searchParams.set('latency', `${Date.now()}-${sampleIndex}`);
        samples.push(await measureLatencyRequest(target, controller.signal));
        if (sampleIndex < LATENCY_SAMPLE_COUNT - 1) await waitBetweenLatencySamples(controller.signal);
      }

      if (!state.latency.active || testId !== state.latency.id) return;
      const minimum = Math.min(...samples);
      const maximum = Math.max(...samples);
      const mean = average(samples);
      const jitter = samples.length > 1
        ? average(samples.slice(1).map((sample, index) => Math.abs(sample - samples[index])))
        : 0;
      setText(elements.latencyMain, `Latência HTTP aproximada: ${formatLatency(mean)}`);
      setText(elements.latencyMinimum, formatLatency(minimum));
      setText(elements.latencyAverage, formatLatency(mean));
      setText(elements.latencyMaximum, formatLatency(maximum));
      setText(elements.latencyJitter, formatLatency(jitter));
      setStatus(elements.latencyStatus, 'Teste concluído. Mede apenas requisições HTTP ao próprio CV GAMES.', 'success');
    } catch (error) {
      if (error && error.name === 'AbortError') {
        if (testId === state.latency.id) setStatus(elements.latencyStatus, 'Teste de latência cancelado.', 'default');
      } else if (error && error.message === 'latency-timeout' && testId === state.latency.id) {
        setText(elements.latencyMain, 'Tempo esgotado');
        setStatus(elements.latencyStatus, 'Uma requisição demorou demais para responder. Tente novamente mais tarde.', 'error');
      } else if (testId === state.latency.id) {
        setText(elements.latencyMain, 'Não foi possível medir agora');
        setStatus(elements.latencyStatus, 'Não foi possível concluir a requisição ao CV GAMES. Verifique sua conexão e tente novamente.', 'error');
      }
    } finally {
      if (testId === state.latency.id) {
        state.latency.active = false;
        state.latency.controller = null;
        updateLatencyControls();
      }
    }
  }

  const STANDARD_GAMEPAD_BUTTON_NAMES = {
    0: 'principal inferior',
    1: 'principal direito',
    2: 'principal esquerdo',
    3: 'principal superior',
    4: 'ombro esquerdo',
    5: 'ombro direito',
    6: 'gatilho esquerdo',
    7: 'gatilho direito',
    8: 'selecionar',
    9: 'iniciar',
    10: 'analógico esquerdo',
    11: 'analógico direito',
    12: 'direcional para cima',
    13: 'direcional para baixo',
    14: 'direcional para esquerda',
    15: 'direcional para direita',
  };
  const GAMEPAD_DRIFT_DELAY = 550;
  const GAMEPAD_BUTTON_ACTIVE_VALUE = 0.1;

  const gamepadTool = {
    elements: {},
    axisNodes: [],
    buttonNodes: [],
    driftSince: null,
    initialized: false,
    lastDriftMessage: '',
    lastStatus: '',
    lastTopology: '',
    rafId: null,
    selectedIndex: null,
    visualControls: new Map(),
  };

  const keyboardTool = {
    elements: {},
    initialized: false,
    lastCode: '',
    pressed: new Set(),
    visualKeys: new Map(),
  };

  const mouseTool = {
    counts: { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 },
    elements: {},
    initialized: false,
    pressed: new Set(),
  };

  function formatGamepadValue(value) {
    return formatNumber(Number(value) || 0, 2);
  }

  function getConnectedGamepads() {
    if (!navigator.getGamepads) return [];
    try {
      return Array.from(navigator.getGamepads() || []).filter((gamepad) => gamepad && gamepad.connected !== false);
    } catch (error) {
      return [];
    }
  }

  function getLiveGamepad(index) {
    if (index === null || index === undefined || !navigator.getGamepads) return null;
    try {
      const gamepad = navigator.getGamepads()[index];
      return gamepad && gamepad.connected !== false ? gamepad : null;
    } catch (error) {
      return null;
    }
  }

  function setGamepadStatus(message, tone) {
    if (!gamepadTool.elements.status || gamepadTool.lastStatus === `${tone || 'default'}|${message}`) return;
    gamepadTool.lastStatus = `${tone || 'default'}|${message}`;
    setStatus(gamepadTool.elements.status, message, tone);
  }

  function setGamepadDrift(message, tone) {
    const driftElement = gamepadTool.elements.drift;
    if (!driftElement || gamepadTool.lastDriftMessage === `${tone || 'default'}|${message}`) return;
    gamepadTool.lastDriftMessage = `${tone || 'default'}|${message}`;
    setText(driftElement, message);
    driftElement.dataset.tone = tone || 'default';
  }

  function gamepadTopology(gamepads) {
    return gamepads.map((gamepad) => [
      gamepad.index,
      gamepad.id,
      gamepad.mapping || '',
      gamepad.buttons ? gamepad.buttons.length : 0,
      gamepad.axes ? gamepad.axes.length : 0,
    ].join(':')).join('|');
  }

  function getHapticActuator(gamepad) {
    if (!gamepad) return null;
    if (gamepad.vibrationActuator && (typeof gamepad.vibrationActuator.playEffect === 'function' || typeof gamepad.vibrationActuator.pulse === 'function')) {
      return gamepad.vibrationActuator;
    }
    return Array.from(gamepad.hapticActuators || []).find((actuator) => actuator && (typeof actuator.playEffect === 'function' || typeof actuator.pulse === 'function')) || null;
  }

  function createGamepadOption(gamepad) {
    const option = document.createElement('option');
    option.value = String(gamepad.index);
    option.textContent = `Controle ${gamepad.index + 1} — ${gamepad.id || 'sem nome informado'}`;
    return option;
  }

  function updateGamepadSelector(gamepads, preferredIndex) {
    const toolElements = gamepadTool.elements;
    const signature = gamepadTopology(gamepads);

    if (!gamepads.length) {
      gamepadTool.selectedIndex = null;
      gamepadTool.lastTopology = '';
      toolElements.selectorWrap.hidden = true;
      toolElements.details.hidden = true;
      toolElements.vibrate.hidden = true;
      toolElements.select.replaceChildren();
      toolElements.rawButtons.replaceChildren();
      toolElements.axisList.replaceChildren();
      gamepadTool.buttonNodes = [];
      gamepadTool.axisNodes = [];
      gamepadTool.driftSince = null;
      setGamepadDrift('Sem movimento acima da deadzone.', 'default');
      setGamepadStatus('Nenhum controle detectado. Conecte um controle USB ou Bluetooth e pressione algum botão.', 'default');
      return null;
    }

    const selectedStillConnected = gamepads.some((gamepad) => gamepad.index === gamepadTool.selectedIndex);
    if (!selectedStillConnected) {
      const preferred = gamepads.find((gamepad) => gamepad.index === preferredIndex);
      gamepadTool.selectedIndex = (preferred || gamepads[0]).index;
    }

    if (signature !== gamepadTool.lastTopology) {
      gamepadTool.lastTopology = signature;
      toolElements.select.replaceChildren(...gamepads.map(createGamepadOption));
    }

    toolElements.select.value = String(gamepadTool.selectedIndex);
    toolElements.selectorWrap.hidden = false;
    toolElements.details.hidden = false;
    setGamepadStatus(`${gamepads.length} controle${gamepads.length === 1 ? '' : 's'} detectado${gamepads.length === 1 ? '' : 's'}.`, 'success');
    return getLiveGamepad(gamepadTool.selectedIndex) || gamepads.find((gamepad) => gamepad.index === gamepadTool.selectedIndex) || null;
  }

  function createGamepadRawButton(index, mapping) {
    const item = document.createElement('div');
    const title = document.createElement('strong');
    const stateLabel = document.createElement('span');
    title.textContent = `Botão ${index}${mapping === 'standard' && STANDARD_GAMEPAD_BUTTON_NAMES[index] ? ` — ${STANDARD_GAMEPAD_BUTTON_NAMES[index]}` : ''}`;
    stateLabel.textContent = 'Solto · 0,00';
    item.className = 'gamepad-raw-button';
    item.dataset.pressed = 'false';
    item.append(title, stateLabel);
    return { item, stateLabel };
  }

  function createGamepadAxis(index) {
    const item = document.createElement('div');
    const title = document.createElement('strong');
    const value = document.createElement('span');
    title.textContent = `Eixo ${index}`;
    value.textContent = '0,00';
    item.append(title, value);
    return { item, value };
  }

  function ensureGamepadRawData(gamepad) {
    const buttons = Array.from(gamepad.buttons || []);
    const axes = Array.from(gamepad.axes || []);
    const mapping = gamepad.mapping || '';
    if (gamepadTool.buttonNodes.length !== buttons.length || gamepadTool.buttonNodes.mapping !== mapping) {
      gamepadTool.buttonNodes = buttons.map((button, index) => createGamepadRawButton(index, mapping));
      gamepadTool.buttonNodes.mapping = mapping;
      gamepadTool.elements.rawButtons.replaceChildren(...gamepadTool.buttonNodes.map((node) => node.item));
    }
    if (gamepadTool.axisNodes.length !== axes.length) {
      gamepadTool.axisNodes = axes.map((axis, index) => createGamepadAxis(index));
      gamepadTool.elements.axisList.replaceChildren(...gamepadTool.axisNodes.map((node) => node.item));
    }
  }

  function getGamepadButton(gamepad, index) {
    const button = gamepad.buttons && gamepad.buttons[index];
    const value = button && Number.isFinite(Number(button.value)) ? Number(button.value) : 0;
    return { pressed: Boolean(button && button.pressed) || value > GAMEPAD_BUTTON_ACTIVE_VALUE, value };
  }

  function getGamepadAxis(gamepad, index) {
    const value = gamepad.axes && Number(gamepad.axes[index]);
    return Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
  }

  function updateGamepadStick(name, x, y) {
    const thumb = gamepadTool.elements[`${name}Thumb`];
    const text = gamepadTool.elements[`${name}Axis`];
    if (!thumb || !text) return;
    thumb.style.setProperty('--axis-x', String(x));
    thumb.style.setProperty('--axis-y', String(y));
    setText(text, `X: ${formatGamepadValue(x)} · Y: ${formatGamepadValue(y)}`);
  }

  function updateGamepadDrift(gamepad) {
    const deadzone = Number(gamepadTool.elements.deadzone.value) || 0.1;
    const hasButtonInput = Array.from(gamepad.buttons || []).some((button) => {
      const value = button && Number.isFinite(Number(button.value)) ? Number(button.value) : 0;
      return Boolean(button && button.pressed) || value > GAMEPAD_BUTTON_ACTIVE_VALUE;
    });
    const movingAxes = Array.from(gamepad.axes || []).filter((axis) => Math.abs(Number(axis) || 0) > deadzone);
    if (!hasButtonInput && movingAxes.length) {
      if (gamepadTool.driftSince === null) gamepadTool.driftSince = performance.now();
      const elapsed = performance.now() - gamepadTool.driftSince;
      const message = elapsed >= GAMEPAD_DRIFT_DELAY
        ? `Possível drift / movimento em repouso acima de ${formatGamepadValue(deadzone)}.`
        : `Movimento acima de ${formatGamepadValue(deadzone)} observado; aguardando confirmação.`;
      setGamepadDrift(message, elapsed >= GAMEPAD_DRIFT_DELAY ? 'warning' : 'default');
    } else {
      gamepadTool.driftSince = null;
      setGamepadDrift('Sem movimento acima da deadzone.', 'success');
    }
  }

  function renderGamepad(gamepad) {
    if (!gamepad) return;
    const toolElements = gamepadTool.elements;
    setText(toolElements.name, gamepad.id || 'Sem nome informado pelo navegador');
    setText(toolElements.index, String(gamepad.index));
    setText(toolElements.buttonCount, String((gamepad.buttons || []).length));
    setText(toolElements.axisCount, String((gamepad.axes || []).length));
    setText(toolElements.mapping, gamepad.mapping || 'não informado');
    toolElements.vibrate.hidden = !getHapticActuator(gamepad);

    ensureGamepadRawData(gamepad);
    gamepadTool.buttonNodes.forEach((node, index) => {
      const button = getGamepadButton(gamepad, index);
      node.item.dataset.pressed = String(button.pressed);
      setText(node.stateLabel, `${button.pressed ? 'Pressionado' : 'Solto'} · ${formatGamepadValue(button.value)}`);
    });
    gamepadTool.axisNodes.forEach((node, index) => setText(node.value, formatGamepadValue(getGamepadAxis(gamepad, index))));
    gamepadTool.visualControls.forEach((control, index) => {
      const button = getGamepadButton(gamepad, index);
      control.dataset.pressed = String(button.pressed);
    });
    updateGamepadStick('left', getGamepadAxis(gamepad, 0), getGamepadAxis(gamepad, 1));
    updateGamepadStick('right', getGamepadAxis(gamepad, 2), getGamepadAxis(gamepad, 3));
    updateGamepadDrift(gamepad);
  }

  function stopGamepadLoop() {
    cancelFrame(gamepadTool.rafId);
    gamepadTool.rafId = null;
  }

  function gamepadFrame() {
    gamepadTool.rafId = null;
    if (document.hidden || !gamepadTool.initialized) return;
    const currentGamepad = updateGamepadSelector(getConnectedGamepads());
    if (!currentGamepad) return;
    renderGamepad(currentGamepad);
    gamepadTool.rafId = window.requestAnimationFrame(gamepadFrame);
  }

  function ensureGamepadLoop() {
    if (!gamepadTool.initialized || document.hidden || gamepadTool.rafId !== null || !getConnectedGamepads().length) return;
    gamepadTool.rafId = window.requestAnimationFrame(gamepadFrame);
  }

  function refreshGamepads(preferredIndex) {
    if (!gamepadTool.initialized) return;
    const currentGamepad = updateGamepadSelector(getConnectedGamepads(), preferredIndex);
    if (currentGamepad) {
      renderGamepad(currentGamepad);
      ensureGamepadLoop();
    } else {
      stopGamepadLoop();
    }
  }

  async function testGamepadVibration() {
    const gamepad = getLiveGamepad(gamepadTool.selectedIndex);
    const actuator = getHapticActuator(gamepad);
    if (!actuator) {
      setGamepadStatus('Este controle não disponibiliza vibração neste navegador.', 'default');
      return;
    }
    try {
      if (typeof actuator.playEffect === 'function') {
        await actuator.playEffect('dual-rumble', {
          startDelay: 0,
          duration: 160,
          strongMagnitude: 0.35,
          weakMagnitude: 0.35,
        });
      } else if (typeof actuator.pulse === 'function') {
        await actuator.pulse(0.4, 160);
      }
      setGamepadStatus('Vibração de teste enviada ao controle selecionado.', 'success');
    } catch (error) {
      setGamepadStatus('Não foi possível acionar a vibração deste controle neste navegador.', 'default');
    }
  }

  function initGamepadTool() {
    const toolElements = gamepadTool.elements;
    toolElements.status = query('[data-gamepad-status]');
    toolElements.selectorWrap = query('[data-gamepad-selector-wrap]');
    toolElements.select = query('[data-gamepad-select]');
    toolElements.vibrate = query('[data-gamepad-vibrate]');
    toolElements.details = query('[data-gamepad-details]');
    toolElements.name = query('[data-gamepad-name]');
    toolElements.index = query('[data-gamepad-index]');
    toolElements.buttonCount = query('[data-gamepad-button-count]');
    toolElements.axisCount = query('[data-gamepad-axis-count]');
    toolElements.mapping = query('[data-gamepad-mapping]');
    toolElements.deadzone = query('[data-gamepad-deadzone]');
    toolElements.deadzoneValue = query('[data-gamepad-deadzone-value]');
    toolElements.drift = query('[data-gamepad-drift]');
    toolElements.leftThumb = query('[data-gamepad-stick-thumb="left"]');
    toolElements.rightThumb = query('[data-gamepad-stick-thumb="right"]');
    toolElements.leftAxis = query('[data-gamepad-left-axis]');
    toolElements.rightAxis = query('[data-gamepad-right-axis]');
    toolElements.rawButtons = query('[data-gamepad-raw-buttons]');
    toolElements.axisList = query('[data-gamepad-axis-list]');
    if (Object.values(toolElements).some((element) => !element)) return;

    gamepadTool.initialized = true;
    document.querySelectorAll('[data-gamepad-control]').forEach((control) => {
      gamepadTool.visualControls.set(Number(control.dataset.gamepadControl), control);
    });
    toolElements.deadzoneValue.textContent = formatGamepadValue(toolElements.deadzone.value);
    toolElements.deadzone.addEventListener('input', () => {
      toolElements.deadzoneValue.textContent = formatGamepadValue(toolElements.deadzone.value);
      const gamepad = getLiveGamepad(gamepadTool.selectedIndex);
      if (gamepad) updateGamepadDrift(gamepad);
    });
    toolElements.select.addEventListener('change', () => {
      gamepadTool.selectedIndex = Number(toolElements.select.value);
      refreshGamepads(gamepadTool.selectedIndex);
    });
    toolElements.vibrate.addEventListener('click', testGamepadVibration);
    window.addEventListener('gamepadconnected', (event) => refreshGamepads(event.gamepad && event.gamepad.index));
    window.addEventListener('gamepaddisconnected', () => refreshGamepads());

    if (!navigator.getGamepads) {
      setGamepadStatus('Este navegador não disponibiliza a Gamepad API.', 'error');
      return;
    }
    refreshGamepads();
  }

  function isEditableElement(target) {
    if (!(target instanceof Element)) return false;
    return target.isContentEditable || Boolean(target.closest('input, textarea, select, [contenteditable]'));
  }

  function renderKeyboardTool() {
    if (!keyboardTool.initialized) return;
    keyboardTool.visualKeys.forEach((key, code) => {
      const pressed = keyboardTool.pressed.has(code);
      key.dataset.pressed = String(pressed);
    });
    const pressedCodes = Array.from(keyboardTool.pressed);
    setText(keyboardTool.elements.current, pressedCodes.length ? pressedCodes.join(' + ') : 'Nenhuma');
    setText(keyboardTool.elements.count, String(pressedCodes.length));
    setText(keyboardTool.elements.last, keyboardTool.lastCode || '—');
  }

  function clearKeyboardState() {
    if (!keyboardTool.initialized || !keyboardTool.pressed.size) return;
    keyboardTool.pressed.clear();
    renderKeyboardTool();
  }

  function initKeyboardTool() {
    const toolElements = keyboardTool.elements;
    toolElements.current = query('[data-keyboard-current]');
    toolElements.last = query('[data-keyboard-last]');
    toolElements.count = query('[data-keyboard-count]');
    toolElements.status = query('[data-keyboard-status]');
    if (Object.values(toolElements).some((element) => !element)) return;

    document.querySelectorAll('[data-key-code]').forEach((key) => keyboardTool.visualKeys.set(key.dataset.keyCode, key));
    keyboardTool.initialized = true;
    renderKeyboardTool();
    window.addEventListener('keydown', (event) => {
      if (isEditableElement(event.target) || !event.code) return;
      keyboardTool.pressed.add(event.code);
      keyboardTool.lastCode = event.code;
      setStatus(toolElements.status, 'Teclas exibidas apenas em tempo real nesta página.', 'default');
      renderKeyboardTool();
    });
    window.addEventListener('keyup', (event) => {
      if (!event.code || !keyboardTool.pressed.delete(event.code)) return;
      renderKeyboardTool();
    });
    window.addEventListener('blur', clearKeyboardState);
    document.addEventListener('focusin', (event) => {
      if (isEditableElement(event.target)) clearKeyboardState();
    });
  }

  function mouseButtonName(button) {
    return ({ 0: 'esquerdo', 1: 'meio', 2: 'direito', 3: 'Mouse 4', 4: 'Mouse 5' })[button] || `Botão ${button}`;
  }

  function renderMouseTool() {
    if (!mouseTool.initialized) return;
    [0, 1, 2, 3, 4].forEach((button) => {
      const pressed = mouseTool.pressed.has(button);
      const stateElement = mouseTool.elements.states.get(button);
      const countElement = mouseTool.elements.counts.get(button);
      if (stateElement) {
        stateElement.textContent = pressed ? 'Pressionado' : 'Solto';
        stateElement.parentElement.dataset.active = String(pressed);
      }
      if (countElement) countElement.textContent = String(mouseTool.counts[button]);
    });
  }

  function clearMouseState() {
    if (!mouseTool.initialized || !mouseTool.pressed.size) return;
    mouseTool.pressed.clear();
    renderMouseTool();
  }

  function updateMousePosition(event) {
    const area = mouseTool.elements.area;
    const rect = area.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, event.clientY - rect.top));
    area.style.setProperty('--mouse-x', `${(x / rect.width) * 100}%`);
    area.style.setProperty('--mouse-y', `${(y / rect.height) * 100}%`);
    area.dataset.hasCursor = 'true';
    setText(mouseTool.elements.position, `X: ${Math.round(x)} · Y: ${Math.round(y)}`);
    setText(mouseTool.elements.movement, `X: ${Math.round(event.movementX || 0)} · Y: ${Math.round(event.movementY || 0)}`);
  }

  function initMouseTool() {
    const toolElements = mouseTool.elements;
    toolElements.area = query('[data-mouse-area]');
    toolElements.position = query('[data-mouse-position]');
    toolElements.movement = query('[data-mouse-movement]');
    toolElements.wheel = query('[data-mouse-wheel]');
    toolElements.status = query('[data-mouse-status]');
    if (Object.values(toolElements).some((element) => !element)) return;
    toolElements.states = new Map();
    toolElements.counts = new Map();
    document.querySelectorAll('[data-mouse-button-state]').forEach((element) => toolElements.states.set(Number(element.dataset.mouseButtonState), element));
    document.querySelectorAll('[data-mouse-count]').forEach((element) => toolElements.counts.set(Number(element.dataset.mouseCount), element));
    mouseTool.initialized = true;
    renderMouseTool();

    toolElements.area.addEventListener('mousemove', updateMousePosition);
    toolElements.area.addEventListener('mousedown', (event) => {
      if (!(event.button in mouseTool.counts)) return;
      mouseTool.pressed.add(event.button);
      mouseTool.counts[event.button] += 1;
      setStatus(toolElements.status, `Botão ${mouseButtonName(event.button)} detectado na área de teste.`, 'success');
      renderMouseTool();
    });
    toolElements.area.addEventListener('mouseup', (event) => {
      if (!mouseTool.pressed.delete(event.button)) return;
      renderMouseTool();
    });
    toolElements.area.addEventListener('wheel', (event) => {
      const direction = event.deltaY < 0 ? 'para cima' : event.deltaY > 0 ? 'para baixo' : 'horizontal';
      setText(toolElements.wheel, `${direction} · ΔY: ${Math.round(event.deltaY)} · ΔX: ${Math.round(event.deltaX)}`);
    });
    toolElements.area.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      setStatus(toolElements.status, 'Clique direito detectado dentro da área de teste.', 'success');
    });
    toolElements.area.addEventListener('auxclick', (event) => {
      if (event.button > 0) event.preventDefault();
    });
    window.addEventListener('mouseup', clearMouseState);
    window.addEventListener('blur', clearMouseState);
  }

  function cleanup() {
    if (state.stopwatch.startedAt !== null) pauseStopwatch();
    else cancelFrame(state.stopwatch.rafId);
    if (state.countdown.mode === 'running') pauseCountdown();
    else cancelFrame(state.countdown.rafId);
    cancelFpsTest();
    cancelRefreshEstimate();
    abortLatencyTest();
    stopGamepadLoop();
    clearKeyboardState();
    clearMouseState();
  }

  function init() {
    elements.stopwatchDisplay = query('[data-stopwatch-display]');
    elements.stopwatchStart = query('[data-stopwatch-start]');
    elements.stopwatchPause = query('[data-stopwatch-pause]');
    elements.stopwatchReset = query('[data-stopwatch-reset]');
    elements.stopwatchLap = query('[data-stopwatch-lap]');
    elements.stopwatchStatus = query('[data-stopwatch-status]');
    elements.stopwatchLaps = query('[data-stopwatch-laps]');
    elements.countdownHours = query('[data-countdown-hours]');
    elements.countdownMinutes = query('[data-countdown-minutes]');
    elements.countdownSeconds = query('[data-countdown-seconds]');
    elements.countdownDisplay = query('[data-countdown-display]');
    elements.countdownStart = query('[data-countdown-start]');
    elements.countdownPause = query('[data-countdown-pause]');
    elements.countdownResume = query('[data-countdown-resume]');
    elements.countdownCancel = query('[data-countdown-cancel]');
    elements.countdownStatus = query('[data-countdown-status]');
    elements.fpsDuration = query('[data-fps-duration]');
    elements.fpsStart = query('[data-fps-start]');
    elements.fpsRetry = query('[data-fps-retry]');
    elements.fpsCurrent = query('[data-fps-current]');
    elements.fpsAverage = query('[data-fps-average]');
    elements.fpsMinimum = query('[data-fps-minimum]');
    elements.fpsMaximum = query('[data-fps-maximum]');
    elements.frameTime = query('[data-frame-time]');
    elements.frameChart = query('[data-frame-chart]');
    elements.fpsStatus = query('[data-fps-status]');
    elements.refreshRate = query('[data-refresh-rate]');
    elements.refreshFrameTime = query('[data-refresh-frame-time]');
    elements.refreshSamples = query('[data-refresh-samples]');
    elements.refreshStart = query('[data-refresh-start]');
    elements.refreshRetry = query('[data-refresh-retry]');
    elements.refreshStatus = query('[data-refresh-status]');
    elements.screenAvailable = query('[data-screen-available]');
    elements.screenViewport = query('[data-screen-viewport]');
    elements.screenDpr = query('[data-screen-dpr]');
    elements.screenOrientation = query('[data-screen-orientation]');
    elements.currentDpi = query('[data-dpi-current]');
    elements.currentSensitivity = query('[data-sensitivity-current]');
    elements.newDpi = query('[data-dpi-new]');
    elements.sensitivityResult = query('[data-sensitivity-result]');
    elements.currentEdpi = query('[data-edpi-current]');
    elements.newEdpi = query('[data-edpi-new]');
    elements.sensitivityStatus = query('[data-sensitivity-status]');
    elements.onlineStatus = query('[data-online-status]');
    elements.connectionType = query('[data-connection-type]');
    elements.connectionDownlink = query('[data-connection-downlink]');
    elements.connectionRtt = query('[data-connection-rtt]');
    elements.connectionSaveData = query('[data-connection-save-data]');
    elements.connectionNote = query('[data-connection-note]');
    elements.latencyMain = query('[data-latency-main]');
    elements.latencyMinimum = query('[data-latency-minimum]');
    elements.latencyAverage = query('[data-latency-average]');
    elements.latencyMaximum = query('[data-latency-maximum]');
    elements.latencyJitter = query('[data-latency-jitter]');
    elements.latencyStart = query('[data-latency-start]');
    elements.latencyRetry = query('[data-latency-retry]');
    elements.latencyStatus = query('[data-latency-status]');

    if (Object.values(elements).some((element) => !element)) return;

    elements.sensitivityStatus.removeAttribute('role');
    state.stopwatch.laps = [];
    renderStopwatch();
    renderLaps();
    updateStopwatchControls();
    syncCountdownDisplayFromInputs();
    updateCountdownControls();
    updateFpsControls();
    updateRefreshControls();
    updateDisplayInfo();
    updateSensitivity();
    updateConnectionInformation();
    initGamepadTool();
    initKeyboardTool();
    initMouseTool();

    elements.stopwatchStart.addEventListener('click', startStopwatch);
    elements.stopwatchPause.addEventListener('click', pauseStopwatch);
    elements.stopwatchReset.addEventListener('click', resetStopwatch);
    elements.stopwatchLap.addEventListener('click', addStopwatchLap);
    [elements.countdownHours, elements.countdownMinutes, elements.countdownSeconds].forEach((input) => {
      input.addEventListener('input', syncCountdownDisplayFromInputs);
    });
    document.querySelectorAll('[data-countdown-preset]').forEach((button) => {
      button.addEventListener('click', () => applyCountdownPreset(Number(button.dataset.countdownPreset)));
    });
    elements.countdownStart.addEventListener('click', startCountdown);
    elements.countdownPause.addEventListener('click', pauseCountdown);
    elements.countdownResume.addEventListener('click', resumeCountdown);
    elements.countdownCancel.addEventListener('click', cancelCountdown);
    elements.fpsStart.addEventListener('click', startFpsTest);
    elements.fpsRetry.addEventListener('click', startFpsTest);
    elements.refreshStart.addEventListener('click', startRefreshEstimate);
    elements.refreshRetry.addEventListener('click', startRefreshEstimate);
    [elements.currentDpi, elements.currentSensitivity, elements.newDpi].forEach((input) => input.addEventListener('input', updateSensitivity));
    elements.latencyStart.addEventListener('click', startLatencyTest);
    elements.latencyRetry.addEventListener('click', startLatencyTest);
    window.addEventListener('online', updateConnectionInformation);
    window.addEventListener('offline', updateConnectionInformation);
    window.addEventListener('resize', updateDisplayInfo);
    window.screen?.orientation?.addEventListener?.('change', updateDisplayInfo);
    getConnectionInformation()?.addEventListener?.('change', updateConnectionInformation);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        cancelFpsTest('Teste de FPS interrompido porque a aba perdeu foco.');
        cancelRefreshEstimate('Estimativa de taxa interrompida porque a aba perdeu foco.');
        stopGamepadLoop();
        clearKeyboardState();
        clearMouseState();
        return;
      }
      refreshGamepads();
    });
    window.addEventListener('pagehide', cleanup);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
}());
