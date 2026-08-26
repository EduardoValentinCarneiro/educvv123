(function () {
  'use strict';

  const MAX_NES_ROM_BYTES = 8 * 1024 * 1024;
  const MAX_GB_ROM_BYTES = 8 * 1024 * 1024;
  const MAX_GBC_ROM_BYTES = 8 * 1024 * 1024;
  const SUPPORTED_NES_MAPPERS = new Set([
    0, 1, 2, 3, 4, 5, 7, 9, 11, 34, 38, 66, 71, 79, 94, 118, 119, 140, 180, 240, 241,
  ]);
  const SUPPORTED_GAME_BOY_CARTRIDGES = new Set([
    0x00, 0x01, 0x02, 0x03, 0x05, 0x06, 0x0b, 0x0c, 0x0d,
    0x0f, 0x10, 0x11, 0x12, 0x13, 0x19, 0x1a, 0x1b, 0x1c, 0x1d, 0x1e, 0xff,
  ]);
  const GAME_BOY_ROM_SIZES = new Map([
    [0x00, 32 * 1024], [0x01, 64 * 1024], [0x02, 128 * 1024], [0x03, 256 * 1024],
    [0x04, 512 * 1024], [0x05, 1024 * 1024], [0x06, 2 * 1024 * 1024],
    [0x07, 4 * 1024 * 1024], [0x08, 8 * 1024 * 1024],
    [0x52, 72 * 16 * 1024], [0x53, 80 * 16 * 1024], [0x54, 96 * 16 * 1024],
  ]);
  const NINTENDO_LOGO = new Uint8Array([
    0xce, 0xed, 0x66, 0x66, 0xcc, 0x0d, 0x00, 0x0b, 0x03, 0x73, 0x00, 0x83,
    0x00, 0x0c, 0x00, 0x0d, 0x00, 0x08, 0x11, 0x1f, 0x88, 0x89, 0x00, 0x0e,
    0xdc, 0xcc, 0x6e, 0xe6, 0xdd, 0xdd, 0xd9, 0x99, 0xbb, 0xbb, 0x67, 0x63,
    0x6e, 0x0e, 0xec, 0xcc, 0xdd, 0xdc, 0x99, 0x9f, 0xbb, 0xb9, 0x33, 0x3e,
  ]);
  const HOME_BREW_ROM_DIRECTORY = new URL('roms/homebrew/', document.baseURI);
  const HOME_BREW_GAMES = Object.freeze([
    Object.freeze({ id: 'nes-ball-demo', title: 'NES Ball Demo', system: 'nes', fileName: 'nes-ball-demo.nes', bytes: 40976, sha256: 'bc43a96bc2e3d052079f1f46ae3205e4c7899afbd9c3f3ce66b32313ecbefbfe' }),
    Object.freeze({ id: 'table-tennis', title: '8-Bit Table Tennis', system: 'nes', fileName: '8bit-table-tennis.nes', bytes: 40976, sha256: '05122457672f95fcf2ee518c3f37e506617725c2d031100b1b1c8b7785068ea3' }),
    Object.freeze({ id: 'falling', title: 'Falling', system: 'nes', fileName: 'falling.nes', bytes: 40976, sha256: 'e22b947542c2d7e595bf84725b333be7af8189c5965b9c53e356a249c7d79943' }),
    Object.freeze({ id: 'spacegb', title: 'SpaceGB', system: 'gb', fileName: 'space.gb', bytes: 32768, sha256: 'edaa2b14b5b52022b71a0819c8a610bb88267bca71a162e716574a11f7b2a858' }),
    Object.freeze({ id: 'gbc-raytracer', title: 'GBC RayTracer', system: 'gbc', fileName: 'GBC_RayTracer.gbc', bytes: 32768, sha256: 'e37c907b6b2db4782a946034925e10af09e806af6514c454d47e67b22cef9041' }),
  ]);
  const HOME_BREW_GAMES_BY_ID = new Map(HOME_BREW_GAMES.map((game) => [game.id, game]));
  const GAME_BOY_KEYBOARD = Object.freeze({
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    KeyX: 'a', KeyZ: 'b', Enter: 'start', Tab: 'select',
  });

  const state = {
    activeAdapter: null,
    gamepadFrame: null,
    gamepadPressed: new Set(),
    homebrewAbortController: null,
    isPaused: false,
    romData: null,
    selectionId: 0,
    source: 'none',
    systemId: 'nes',
    virtualButtons: new Map(),
  };
  const elements = {};

  function getElement(selector) { return document.querySelector(selector); }
  function getAdapters() { return window.CVGamesEmulatorAdapters || {}; }
  function getSystem(systemId) { return SYSTEMS[systemId] || null; }

  const SYSTEMS = Object.freeze({
    nes: Object.freeze({
      id: 'nes', label: 'NES', playerLabel: 'NES', fileLabel: 'jogo NES', extensionLabel: '.nes',
      extensions: Object.freeze(['.nes']), accept: '.nes,application/x-nes-rom', maxBytes: MAX_NES_ROM_BYTES, maxLabel: '8 MiB', screenWidth: 256, screenHeight: 240,
      createAdapter(options) { return new (getAdapters().NESAdapter)(options); },
      getCompatibilityError() { return getAdapters().NESAdapter?.getCompatibilityError?.() || 'O núcleo NES não foi carregado. Atualize a página e tente novamente.'; },
      validate(buffer) { return validateNesRom(buffer); },
    }),
    gb: Object.freeze({
      id: 'gb', label: 'Game Boy', playerLabel: 'Game Boy', fileLabel: 'jogo Game Boy', extensionLabel: '.gb',
      extensions: Object.freeze(['.gb']), accept: '.gb,application/x-gameboy-rom', maxBytes: MAX_GB_ROM_BYTES, maxLabel: '8 MiB', screenWidth: 160, screenHeight: 144,
      createAdapter(options) { return new (getAdapters().GameBoyAdapter)(options); },
      getCompatibilityError() { return getAdapters().GameBoyAdapter?.getCompatibilityError?.() || 'O núcleo Game Boy não foi carregado. Atualize a página e tente novamente.'; },
      validate(buffer) { return validateGameBoyRom(buffer, 'gb'); },
    }),
    gbc: Object.freeze({
      id: 'gbc', label: 'Game Boy Color', playerLabel: 'Game Boy Color', fileLabel: 'jogo Game Boy Color', extensionLabel: '.gbc',
      extensions: Object.freeze(['.gbc']), accept: '.gbc,application/x-gameboy-color-rom', maxBytes: MAX_GBC_ROM_BYTES, maxLabel: '8 MiB', screenWidth: 160, screenHeight: 144,
      createAdapter(options) { return new (getAdapters().GameBoyAdapter)(options); },
      getCompatibilityError() { return getAdapters().GameBoyAdapter?.getCompatibilityError?.() || 'O núcleo Game Boy Color não foi carregado. Atualize a página e tente novamente.'; },
      validate(buffer) { return validateGameBoyRom(buffer, 'gbc'); },
    }),
  });

  function setStatus(message, tone) {
    elements.status.textContent = message;
    elements.status.dataset.tone = tone || 'default';
  }

  function setScreenMessage(message) {
    const messageElement = document.createElement('p');
    messageElement.className = 'emulator-screen-message';
    messageElement.textContent = message;
    elements.screen.replaceChildren(messageElement);
  }

  function setSelectedFileName(fileName, source) {
    elements.fileName.textContent = !fileName
      ? 'Nenhum arquivo selecionado.'
      : source === 'homebrew' ? `Homebrew do CV GAMES: ${fileName}` : `Arquivo selecionado: ${fileName}`;
  }

  function updatePlayerControls() {
    const hasFile = Boolean(state.romData);
    const hasAdapter = Boolean(state.activeAdapter);
    elements.start.disabled = !hasFile || hasAdapter;
    elements.pause.disabled = !hasAdapter;
    elements.reset.disabled = !hasAdapter;
    elements.fullscreen.disabled = !hasAdapter;
    elements.pause.textContent = state.isPaused ? '▶ Retomar' : '⏸ Pausar';
    elements.player.dataset.running = String(hasAdapter && !state.isPaused);
  }

  function updateSystemInterface() {
    const system = getSystem(state.systemId);
    if (!system) return;
    elements.systemOptions.forEach((option) => {
      const selected = option.dataset.systemOption === state.systemId;
      option.classList.toggle('is-selected', selected);
      option.setAttribute('aria-pressed', String(selected));
      if (selected) option.setAttribute('aria-current', 'true');
      else option.removeAttribute('aria-current');
    });
    elements.input.accept = system.accept;
    elements.filePickerLabel.textContent = `Selecionar ${system.fileLabel}`;
    elements.romHelp.textContent = `Aceita arquivos ${system.extensionLabel} compatíveis, com até ${system.maxLabel}. O arquivo não é enviado para o CV GAMES.`;
    elements.playerTitle.textContent = `🎮 Emulador ${system.playerLabel}`;
    elements.touchLayout.setAttribute('aria-label', `Controles de toque ${system.playerLabel}`);
    elements.screen.dataset.system = system.id;
    if (system.id === 'nes') {
      elements.keyboardB.textContent = 'Z ou Y';
      elements.keyboardSelect.textContent = 'Ctrl direito';
      elements.keyboardTurbo.hidden = false;
      elements.keyboardNote.textContent = 'Um controle físico com layout padrão também pode ser usado: A, B, Select, Start e direcional seguem os botões equivalentes do controle.';
    } else {
      elements.keyboardB.textContent = 'Z';
      elements.keyboardSelect.textContent = 'Tab';
      elements.keyboardTurbo.hidden = true;
      elements.keyboardNote.textContent = 'Um controle físico com layout padrão também pode ser usado: B, A, Select, Start e direcional seguem os botões equivalentes do controle.';
    }
  }

  function validateNesRom(buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 16) return { error: 'O arquivo selecionado não contém um cabeçalho NES válido.' };
    if (bytes[0] !== 0x4e || bytes[1] !== 0x45 || bytes[2] !== 0x53 || bytes[3] !== 0x1a) return { error: 'Este arquivo não é uma ROM NES compatível no formato iNES.' };
    if ((bytes[7] & 0x0c) === 0x08) return { error: 'Arquivos NES 2.0 ainda não são aceitos nesta versão.' };
    if ((bytes[7] & 0x03) !== 0) return { error: 'Este arquivo é destinado a uma variação de console NES que ainda não é aceita.' };
    const prgBanks = bytes[4];
    const chrBanks = bytes[5];
    const mapper = (bytes[6] >> 4) | (bytes[7] & 0xf0);
    const trainerSize = bytes[6] & 0x04 ? 512 : 0;
    const declaredSize = 16 + trainerSize + (prgBanks * 16384) + (chrBanks * 8192);
    if (prgBanks === 0 || declaredSize > MAX_NES_ROM_BYTES || declaredSize > bytes.length) return { error: 'O tamanho declarado no cabeçalho do arquivo é inválido ou incompatível com esta versão.' };
    if (!SUPPORTED_NES_MAPPERS.has(mapper)) return { error: 'Este cartucho utiliza um mapper NES que ainda não é compatível com esta versão do emulador.' };
    return { error: '', warning: '' };
  }

  function hasNintendoLogo(bytes) { return NINTENDO_LOGO.every((byte, index) => bytes[0x0104 + index] === byte); }

  function hasValidGameBoyHeaderChecksum(bytes) {
    let checksum = 0;
    for (let index = 0x0134; index <= 0x014c; index += 1) checksum = (checksum - bytes[index] - 1) & 0xff;
    return checksum === bytes[0x014d];
  }

  function validateGameBoyRom(buffer, systemId) {
    const bytes = new Uint8Array(buffer);
    const system = getSystem(systemId);
    if (!system || bytes.length < 0x0150) return { error: 'O arquivo selecionado não contém um cabeçalho Game Boy válido.' };
    const cgbFlag = bytes[0x0143];
    const cartridgeType = bytes[0x0147];
    const declaredSize = GAME_BOY_ROM_SIZES.get(bytes[0x0148]);
    if (!declaredSize || declaredSize > system.maxBytes || declaredSize > bytes.length) return { error: 'O tamanho declarado no cabeçalho Game Boy é inválido ou não corresponde ao arquivo.' };
    if (!SUPPORTED_GAME_BOY_CARTRIDGES.has(cartridgeType)) return { error: 'Este cartucho Game Boy utiliza um tipo que ainda não é compatível com esta versão.' };
    if (systemId === 'gb' && cgbFlag === 0xc0) return { error: 'Este arquivo é exclusivo de Game Boy Color. Selecione Game Boy Color para carregá-lo.' };
    if (systemId === 'gbc' && cgbFlag !== 0x80 && cgbFlag !== 0xc0) return { error: 'Este arquivo não informa compatibilidade com Game Boy Color. Selecione Game Boy para carregá-lo.' };
    if (!hasNintendoLogo(bytes) && !hasValidGameBoyHeaderChecksum(bytes)) return { error: 'O cabeçalho deste arquivo não parece ser uma ROM Game Boy compatível.' };
    return {
      error: '',
      warning: !hasNintendoLogo(bytes) || !hasValidGameBoyHeaderChecksum(bytes)
        ? 'O cabeçalho é incomum, mas o arquivo será tratado como homebrew compatível.' : '',
    };
  }

  function abortHomebrewLoad() {
    if (state.homebrewAbortController) {
      state.homebrewAbortController.abort();
      state.homebrewAbortController = null;
    }
  }

  function hasExpectedExtension(fileName, system) {
    if (!fileName || !system) return false;
    const lowerCaseName = fileName.toLowerCase();
    return system.extensions.some((extension) => lowerCaseName.endsWith(extension));
  }

  function getHomebrewRomUrl(game) {
    const system = getSystem(game?.system);
    if (!system || !hasExpectedExtension(game.fileName, system)) return null;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.(?:nes|gb|gbc)$/i.test(game.fileName)) return null;
    const url = new URL(game.fileName, HOME_BREW_ROM_DIRECTORY);
    if (url.origin !== window.location.origin || !url.pathname.startsWith(HOME_BREW_ROM_DIRECTORY.pathname)) return null;
    return url;
  }

  function bufferToHex(buffer) { return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join(''); }

  async function hasExpectedHomebrewIntegrity(romData, game) {
    if (romData.byteLength !== game.bytes) return false;
    if (!window.crypto?.subtle || typeof window.crypto.subtle.digest !== 'function') return true;
    try { return bufferToHex(await window.crypto.subtle.digest('SHA-256', romData)) === game.sha256; } catch { return true; }
  }

  function getGamepads() {
    if (!navigator.getGamepads && !navigator.webkitGetGamepads) return [];
    try { return Array.from((navigator.getGamepads ? navigator.getGamepads() : navigator.webkitGetGamepads()) || []).filter(Boolean); } catch { return []; }
  }

  function updateGamepadIndicator() {
    if (!navigator.getGamepads && !navigator.webkitGetGamepads) {
      elements.gamepad.textContent = 'Controle não disponível neste navegador.';
      return [];
    }
    const pads = getGamepads();
    elements.gamepad.textContent = pads.length ? '🎮 Controle detectado' : '🎮 Nenhum controle detectado';
    return pads;
  }

  function setVirtualButton(action, source, isPressed) {
    if (!state.activeAdapter) return;
    const sources = state.virtualButtons.get(action) || new Set();
    const wasPressed = sources.size > 0;
    if (isPressed) {
      sources.add(source);
      state.virtualButtons.set(action, sources);
    } else {
      sources.delete(source);
      if (sources.size) state.virtualButtons.set(action, sources);
      else state.virtualButtons.delete(action);
    }
    const isNowPressed = sources.size > 0;
    if (state.isPaused || wasPressed === isNowPressed) return;
    if (isNowPressed) state.activeAdapter.press(action);
    else state.activeAdapter.release(action);
  }

  function releaseVirtualButtons() {
    if (state.activeAdapter && !state.isPaused) state.activeAdapter.releaseAll();
    state.virtualButtons.clear();
    state.gamepadPressed.clear();
  }

  function stopGamepadPolling() {
    if (state.gamepadFrame !== null) {
      window.cancelAnimationFrame(state.gamepadFrame);
      state.gamepadFrame = null;
    }
    releaseVirtualButtons();
  }

  function getGamepadButtons(gamepad) {
    const pressed = new Set();
    const primaryButtons = state.systemId === 'nes' ? [[0, 'a'], [1, 'b']] : [[0, 'b'], [1, 'a']];
    [...primaryButtons, [8, 'select'], [9, 'start'], [12, 'up'], [13, 'down'], [14, 'left'], [15, 'right']].forEach(([index, action]) => {
      if (gamepad.buttons[index]?.pressed) pressed.add(action);
    });
    if (gamepad.axes[0] <= -0.5) pressed.add('left');
    if (gamepad.axes[0] >= 0.5) pressed.add('right');
    if (gamepad.axes[1] <= -0.5) pressed.add('up');
    if (gamepad.axes[1] >= 0.5) pressed.add('down');
    return pressed;
  }

  function activeAdapterUsesNativeGamepadMapping() {
    return state.systemId === 'nes' && Boolean(state.activeAdapter?.instance?.gamepad?.gamepadConfig);
  }

  function pollGamepad() {
    if (!state.activeAdapter) return;
    const pads = updateGamepadIndicator();
    const currentPressed = !activeAdapterUsesNativeGamepadMapping() && pads.length ? getGamepadButtons(pads[0]) : new Set();
    state.gamepadPressed.forEach((action) => { if (!currentPressed.has(action)) setVirtualButton(action, 'gamepad', false); });
    currentPressed.forEach((action) => { if (!state.gamepadPressed.has(action)) setVirtualButton(action, 'gamepad', true); });
    state.gamepadPressed = currentPressed;
    state.gamepadFrame = window.requestAnimationFrame(pollGamepad);
  }

  function startGamepadPolling() {
    stopGamepadPolling();
    updateGamepadIndicator();
    state.gamepadFrame = window.requestAnimationFrame(pollGamepad);
  }

  function destroyEmulator() {
    stopGamepadPolling();
    if (state.activeAdapter) {
      try { state.activeAdapter.destroy(); } catch { /* A troca de sistema continua com segurança. */ }
      state.activeAdapter = null;
    }
    state.isPaused = false;
    elements.screen.replaceChildren();
    updatePlayerControls();
  }

  function resetSelectionForSystem(systemId) {
    const system = getSystem(systemId);
    if (!system) return false;
    state.selectionId += 1;
    abortHomebrewLoad();
    destroyEmulator();
    state.romData = null;
    state.source = 'none';
    state.systemId = systemId;
    elements.input.value = '';
    elements.player.hidden = true;
    setSelectedFileName('');
    updateSystemInterface();
    updatePlayerControls();
    return true;
  }

  function selectSystem(systemId) {
    const system = getSystem(systemId);
    if (!system || systemId === state.systemId) return;
    resetSelectionForSystem(systemId);
    setStatus(`Sistema ${system.label} selecionado. Escolha um arquivo ${system.extensionLabel} compatível.`, 'default');
  }

  function showError(message) {
    abortHomebrewLoad();
    destroyEmulator();
    state.romData = null;
    state.source = 'none';
    elements.input.value = '';
    elements.player.hidden = true;
    setStatus(message, 'error');
    setSelectedFileName('');
    updatePlayerControls();
  }

  function readFileAsArrayBuffer(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('file-read-error'));
      reader.onload = () => resolve(reader.result);
      reader.readAsArrayBuffer(file);
    });
  }

  function prepareLoadedRom(romData, fileName, source, system, warning) {
    state.romData = romData;
    state.source = source;
    elements.player.hidden = false;
    setSelectedFileName(fileName, source);
    setScreenMessage('Arquivo pronto. Clique em “Iniciar jogo” para abrir o emulador.');
    const sourceMessage = source === 'homebrew'
      ? 'Homebrew legal carregado do próprio CV GAMES.'
      : `Arquivo ${system.label} compatível selecionado. Ele permanece apenas na memória deste navegador.`;
    setStatus(`${sourceMessage} Clique em “Iniciar jogo” para começar.${warning ? ` ${warning}` : ''}`, 'success');
    updateGamepadIndicator();
    updatePlayerControls();
  }

  async function handleFileSelection(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const system = getSystem(state.systemId);
    if (!system) return;
    const selectionId = ++state.selectionId;
    abortHomebrewLoad();
    destroyEmulator();
    state.romData = null;
    state.source = 'user';
    elements.player.hidden = true;
    setSelectedFileName('');
    if (!hasExpectedExtension(file.name, system)) {
      showError(`Este arquivo não corresponde ao sistema selecionado. Selecione um arquivo ${system.extensionLabel} para ${system.label}.`);
      return;
    }
    if (file.size === 0 || file.size > system.maxBytes) {
      showError(`Este arquivo é grande demais ou está vazio. O limite para ${system.label} nesta versão é de ${system.maxLabel}.`);
      return;
    }
    const compatibilityError = system.getCompatibilityError();
    if (compatibilityError) { showError(compatibilityError); return; }
    setStatus('Lendo o arquivo localmente no seu navegador…', 'loading');
    try {
      const romData = await readFileAsArrayBuffer(file);
      if (selectionId !== state.selectionId || system.id !== state.systemId) return;
      const validation = system.validate(romData);
      if (validation.error) { showError(validation.error); return; }
      prepareLoadedRom(romData, file.name, 'user', system, validation.warning);
    } catch {
      if (selectionId === state.selectionId) showError(`Não foi possível ler o arquivo selecionado. Escolha outro arquivo ${system.extensionLabel} e tente novamente.`);
    }
  }

  async function loadHomebrew(gameId) {
    const game = HOME_BREW_GAMES_BY_ID.get(gameId);
    const system = getSystem(game?.system);
    if (!game || !system) {
      showError('O jogo gratuito solicitado não foi encontrado nesta biblioteca. Escolha um título na página de jogos legais.');
      return;
    }
    const romUrl = getHomebrewRomUrl(game);
    if (!romUrl || !window.fetch) {
      showError('Este homebrew não pôde ser preparado com segurança neste navegador. Tente escolher outro título na biblioteca.');
      return;
    }
    const compatibilityError = system.getCompatibilityError();
    if (compatibilityError) { showError(compatibilityError); return; }
    resetSelectionForSystem(system.id);
    const selectionId = state.selectionId;
    state.source = 'homebrew';
    const controller = new AbortController();
    state.homebrewAbortController = controller;
    setStatus('Preparando o homebrew legal selecionado…', 'loading');
    try {
      const response = await window.fetch(romUrl.href, { method: 'GET', credentials: 'same-origin', mode: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal });
      if (selectionId !== state.selectionId || controller.signal.aborted) return;
      if (!response.ok || new URL(response.url, window.location.href).origin !== window.location.origin) throw new Error('homebrew-request-error');
      const contentLength = Number(response.headers.get('content-length'));
      if (Number.isFinite(contentLength) && (contentLength <= 0 || contentLength > system.maxBytes)) throw new Error('homebrew-size-error');
      const romData = await response.arrayBuffer();
      if (selectionId !== state.selectionId || controller.signal.aborted) return;
      if (!romData.byteLength || romData.byteLength > system.maxBytes) throw new Error('homebrew-size-error');
      const validation = system.validate(romData);
      if (validation.error) throw new Error('homebrew-format-error');
      if (!await hasExpectedHomebrewIntegrity(romData, game)) throw new Error('homebrew-integrity-error');
      if (selectionId !== state.selectionId || controller.signal.aborted) return;
      prepareLoadedRom(romData, game.title, 'homebrew', system, validation.warning);
    } catch (error) {
      if (selectionId === state.selectionId && !controller.signal.aborted && error?.name !== 'AbortError') showError('Não foi possível carregar este homebrew legal. O arquivo não foi iniciado e nenhum endereço externo foi usado.');
    } finally {
      if (state.homebrewAbortController === controller) state.homebrewAbortController = null;
    }
  }

  function handleRuntimeError() {
    const system = getSystem(state.systemId);
    destroyEmulator();
    setScreenMessage('O emulador encontrou um erro durante a execução deste arquivo.');
    setStatus(`Não foi possível executar este arquivo ${system?.label || ''} neste navegador. Tente outro arquivo compatível.`, 'error');
  }

  async function startEmulator() {
    const system = getSystem(state.systemId);
    if (!system || !state.romData) { setStatus(`Selecione primeiro um arquivo ${system?.extensionLabel || 'compatível'}.`, 'error'); return; }
    const compatibilityError = system.getCompatibilityError();
    if (compatibilityError) { setStatus(compatibilityError, 'error'); return; }
    destroyEmulator();
    elements.player.hidden = false;
    setStatus('Iniciando o emulador local…', 'loading');
    const adapter = system.createAdapter({ container: elements.screen, romData: state.romData, systemId: system.id, onRuntimeError: handleRuntimeError });
    state.activeAdapter = adapter;
    try {
      await adapter.start();
      if (state.activeAdapter !== adapter) { adapter.destroy(); return; }
      state.isPaused = false;
      setStatus('Jogo em execução localmente. Use teclado, controle ou os botões de toque.', 'success');
      startGamepadPolling();
      updatePlayerControls();
    } catch (error) {
      if (state.activeAdapter !== adapter) return;
      if (error?.message && /^(?:O arquivo|O núcleo|Seu navegador|Não foi possível)/.test(error.message)) {
        destroyEmulator();
        setScreenMessage('O emulador não pôde iniciar este arquivo.');
        setStatus(error.message, 'error');
      } else handleRuntimeError();
    }
  }

  function togglePause() {
    if (!state.activeAdapter) return;
    try {
      if (state.isPaused) {
        state.activeAdapter.resume();
        state.isPaused = false;
        setStatus('Jogo retomado.', 'success');
      } else {
        releaseVirtualButtons();
        state.activeAdapter.pause();
        state.isPaused = true;
        setStatus('Jogo pausado.', 'default');
      }
      updatePlayerControls();
    } catch { handleRuntimeError(); }
  }

  function resetEmulator() {
    if (!state.activeAdapter) return;
    try {
      const wasPaused = state.isPaused;
      releaseVirtualButtons();
      state.activeAdapter.reset();
      state.isPaused = wasPaused;
      setStatus('Jogo reiniciado.', 'success');
      updatePlayerControls();
    } catch { handleRuntimeError(); }
  }

  async function toggleFullscreen() {
    if (!state.activeAdapter) return;
    if (!document.fullscreenEnabled) { setStatus('A tela cheia não é suportada por este navegador.', 'error'); return; }
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await elements.screen.requestFullscreen();
      state.activeAdapter.resize?.();
    } catch { setStatus('A tela cheia não pôde ser ativada neste navegador.', 'error'); }
  }

  function bindTouchControls() {
    document.querySelectorAll('[data-touch-button]').forEach((buttonElement) => {
      const action = buttonElement.dataset.touchButton;
      if (!['up', 'down', 'left', 'right', 'a', 'b', 'select', 'start'].includes(action)) return;
      const source = `touch-${action}`;
      const release = (event) => { event.preventDefault(); setVirtualButton(action, source, false); };
      buttonElement.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        buttonElement.setPointerCapture?.(event.pointerId);
        setVirtualButton(action, source, true);
      });
      buttonElement.addEventListener('pointerup', release);
      buttonElement.addEventListener('pointercancel', release);
      buttonElement.addEventListener('lostpointercapture', release);
      buttonElement.addEventListener('pointerleave', (event) => { if (event.buttons === 0) release(event); });
    });
  }

  function isEditableTarget(target) {
    return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
  }

  function bindGameBoyKeyboard() {
    document.addEventListener('keydown', (event) => {
      if (state.systemId === 'nes' || !state.activeAdapter || state.isPaused || isEditableTarget(event.target)) return;
      const action = GAME_BOY_KEYBOARD[event.code];
      if (!action) return;
      event.preventDefault();
      setVirtualButton(action, 'keyboard', true);
    });
    document.addEventListener('keyup', (event) => {
      if (state.systemId === 'nes' || !state.activeAdapter || isEditableTarget(event.target)) return;
      const action = GAME_BOY_KEYBOARD[event.code];
      if (!action) return;
      event.preventDefault();
      setVirtualButton(action, 'keyboard', false);
    });
    window.addEventListener('blur', releaseVirtualButtons);
  }

  function init() {
    elements.input = getElement('[data-rom-input]');
    elements.fileName = getElement('[data-rom-file-name]');
    elements.status = getElement('[data-emulator-status]');
    elements.player = getElement('[data-emulator-player]');
    elements.screen = getElement('[data-emulator-screen]');
    elements.start = getElement('[data-emulator-start]');
    elements.pause = getElement('[data-emulator-pause]');
    elements.reset = getElement('[data-emulator-reset]');
    elements.fullscreen = getElement('[data-emulator-fullscreen]');
    elements.change = getElement('[data-emulator-change]');
    elements.gamepad = getElement('[data-gamepad-status]');
    elements.filePickerLabel = getElement('[data-rom-picker-label]');
    elements.romHelp = getElement('[data-rom-help]');
    elements.playerTitle = getElement('[data-emulator-player-title]');
    elements.touchLayout = getElement('[data-touch-layout]');
    elements.keyboardB = getElement('[data-keyboard-b]');
    elements.keyboardSelect = getElement('[data-keyboard-select]');
    elements.keyboardTurbo = getElement('[data-keyboard-turbo]');
    elements.keyboardNote = getElement('[data-keyboard-note]');
    elements.systemOptions = Array.from(document.querySelectorAll('[data-system-option]'));
    const required = [elements.input, elements.fileName, elements.status, elements.player, elements.screen, elements.start, elements.pause, elements.reset, elements.fullscreen, elements.change, elements.gamepad, elements.filePickerLabel, elements.romHelp, elements.playerTitle, elements.touchLayout, elements.keyboardB, elements.keyboardSelect, elements.keyboardTurbo, elements.keyboardNote];
    if (required.some((element) => !element)) return;
    elements.input.addEventListener('change', handleFileSelection);
    elements.start.addEventListener('click', startEmulator);
    elements.pause.addEventListener('click', togglePause);
    elements.reset.addEventListener('click', resetEmulator);
    elements.fullscreen.addEventListener('click', toggleFullscreen);
    elements.change.addEventListener('click', () => elements.input.click());
    elements.systemOptions.forEach((option) => option.addEventListener('click', () => selectSystem(option.dataset.systemOption)));
    document.addEventListener('fullscreenchange', () => {
      elements.fullscreen.textContent = document.fullscreenElement ? '↙ Sair da tela cheia' : '⛶ Tela cheia';
      state.activeAdapter?.resize?.();
    });
    window.addEventListener('gamepadconnected', updateGamepadIndicator);
    window.addEventListener('gamepaddisconnected', updateGamepadIndicator);
    window.addEventListener('beforeunload', () => { abortHomebrewLoad(); destroyEmulator(); }, { once: true });
    bindTouchControls();
    bindGameBoyKeyboard();
    updateSystemInterface();
    updateGamepadIndicator();
    updatePlayerControls();
    const requestedHomebrew = new URLSearchParams(window.location.search).get('homebrew');
    if (requestedHomebrew !== null) loadHomebrew(requestedHomebrew);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
}());
