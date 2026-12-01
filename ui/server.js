'use strict';
/* Pantalla de un servidor: encabezado con estado y controles siempre visibles, y las pestañas
   Resumen, Mundo, Copias, Grupo y Ajustes (Consola, Jugadores y Mods tienen su propio archivo). */

const TABS = [['summary', 'Resumen'], ['console', 'Consola'], ['players', 'Jugadores'], ['mods', 'Mods'], ['packs', 'Resource packs'], ['world', 'Mundo'], ['files', 'Archivos'], ['backups', 'Copias'], ['group', 'Grupo'], ['settings', 'Ajustes']];
const tabDraw = {};

routes.server = async function renderServer() {
  const id = state.params.id;
  state.server = await invoke('get_server', { id });
  state.share = await invoke('share_status', { id }).catch(() => null);
  if (!TABS.some(([k]) => k === state.tab)) state.tab = 'summary';
  main.innerHTML = `<div class="page wide">
    <div class="crumbs"><button data-a="nav" data-route="servers">Servidores</button><span>/</span><span class="ellipsis">${esc(state.server.config.name)}</span></div>
    <div id="srv-head" class="stack" style="gap:16px"></div>
    <div class="tabs" role="tablist">${TABS.map(([k, v]) => `<button class="tab ${state.tab === k ? 'on' : ''}" role="tab" aria-selected="${state.tab === k}" data-a="tab" data-v="${k}">${v}${k === 'players' && state.server.status === 'running' && state.server.players.length ? `<span class="n">${state.server.players.length}</span>` : ''}</button>`).join('')}</div>
    <div id="srv-tab"></div></div>`;
  drawHeader();
  await drawTab();
  every(1000, tickCountdown);
  every(5000, () => { if (state.route === 'server' && state.server && (isActive(state.server) || state.server.installing)) refreshServer(); });
};
let lastDrawnTab = null;
async function drawTab() {
  const el = $('#srv-tab');
  if (!el) return;
  // Entrada suave solo al cambiar de pestaña (no en cada actualización automática).
  const changed = lastDrawnTab !== `${state.params.id}|${state.tab}`;
  lastDrawnTab = `${state.params.id}|${state.tab}`;
  if (changed && !reduceMotion()) { el.classList.remove('tab-enter'); void el.offsetWidth; el.classList.add('tab-enter'); }
  try { await (tabDraw[state.tab] || tabDraw.summary)(el); } catch (e) { el.innerHTML = `<div class="note">${icon('alert')}<div class="grow"><b>No se pudo cargar esta sección</b><span class="sm t2">${esc(errMsg(e))}</span></div></div>`; }
}
A.tab = async (el) => {
  if (!(await canLeave())) return;
  guards.length = 0;
  while (leaveHooks.length) { try { leaveHooks.pop()(); } catch { /* nada */ } }
  state.tab = el.dataset.v;
  document.querySelectorAll('.tabs .tab').forEach((t) => { const on = t.dataset.v === state.tab; t.classList.toggle('on', on); t.setAttribute('aria-selected', on); });
  await drawTab();
  const box = $('#srv-tab');
  if (box) { box.classList.remove('tab-enter'); void box.offsetWidth; box.classList.add('tab-enter'); }
};
function openTab(tab) { const b = document.querySelector(`.tabs .tab[data-v="${tab}"]`); if (b) A.tab(b); }

async function refreshServer() {
  try {
    state.server = await invoke('get_server', { id: state.params.id });
    state.share = await invoke('share_status', { id: state.params.id }).catch(() => state.share);
    drawHeader();
    const pl = document.querySelector('.tabs .tab[data-v="players"]');
    if (pl) pl.innerHTML = `Jugadores${state.server.status === 'running' && state.server.players.length ? `<span class="n">${state.server.players.length}</span>` : ''}`;
    tabRefresh[state.tab]?.();
  } catch { /* el servidor pudo haberse borrado */ }
}
const tabRefresh = {};

/* ───────── encabezado y controles ───────── */
function drawHeader() {
  const v = state.server, c = v.config, el = $('#srv-head');
  if (!el) return;
  const s = serverState(v);
  const prog = state.progress[c.id];
  const id = esc(c.id);
  const busy = ['restarting', 'stopping'].includes(s.key) || v.installing || !c.installed;
  const TONES = { start: 'go', resume: 'go', pause: 'hold', restart: 'cycle', stop: 'halt', repair: 'cycle' };
  const btn = (a, ic, label, opts = {}) => `<button class="btn ${opts.pri ? 'pri' : ''}" data-a="${a}" data-id="${id}" ${TONES[a] ? `data-tone="${TONES[a]}"` : ''} ${opts.disabled ? 'disabled' : ''} ${opts.title ? `title="${esc(opts.title)}"` : ''}>${icon(ic, 16)}${label}</button>`;
  let ctl = '';
  const g = state.share?.enabled ? state.share.group : null;
  const hostedElsewhere = g && !g.iAmHost && g.lease?.state === 'hosting' && !isActive(v);
  if (hostedElsewhere) {
    const host = g.members.find((m) => m.isHost);
    const canReq = g.canRequest && g.canRequest.Ok !== undefined;
    const coHost = g.members.find((m) => m.isMe)?.role !== 'jugador';
    // Iniciar y Detener actúan en la PC que lo aloja (no cambian de anfitriona). Pedir alojarlo
    // en esta PC es otra acción («Solicitar ser anfitrión»).
    const hs = g.hostState?.state;
    const canStartThere = g.hostOnline && (hs === 'stopped' || hs === 'error');
    const canStopThere = g.hostOnline && ['ready', 'running', 'preparing', 'starting'].includes(hs);
    ctl = `<span class="host-chip row" style="gap:8px">${pcAvatar(host?.symbol, 26, '', host?.avatar)}<span class="sm"><span class="t3">Lo aloja</span> <b>${esc(host?.name || g.lease.hostName || 'otra PC')}</b>${g.hostOnline ? '' : ' <span class="t3">· no responde</span>'}</span></span>`
      + (canStartThere ? btn('start', 'play', 'Iniciar', { pri: true, disabled: !!pendingOps[c.id], title: `Se enciende en la PC de ${host?.name || 'quien lo aloja'}` }) : '')
      + (canStopThere ? `<button class="btn" data-a="remote-stop" data-id="${id}" data-tone="halt" title="Lo apaga la PC que lo aloja, guardando el mundo">${icon('stop', 16)}Detener</button>` : '')
      + (g.outgoingRequest ? `<button class="btn" disabled>${SHAPES.ring}Solicitud enviada</button>`
        : coHost ? `<button class="btn ${canStartThere ? '' : 'pri'}" data-a="req-send" data-id="${id}" ${canReq ? '' : `disabled title="${esc(g.canRequest?.Err || '')}"`}>${icon('host', 16)}Solicitar ser anfitrión</button>` : '');
  } else if (s.key === 'stopped' || s.key === 'error') {
    ctl = `${s.key === 'error' && c.installed ? btn('repair', 'wrench', 'Reparar') : ''}${btn('start', 'play', 'Iniciar', { pri: true, disabled: busy })}`;
  } else {
    const pauseBtn = s.key === 'paused' ? btn('resume', 'play', 'Reanudar', { pri: true })
      : btn('pause', 'pause', 'Pausar', { disabled: s.key !== 'running' && s.key !== 'saving' || !v.pauseSupported, title: v.pauseSupported ? 'Congela el mundo con /tick freeze; nadie se desconecta' : 'Pausar necesita Minecraft 1.20.3 o posterior' });
    // Compartido y alojado acá: pasarlo a otra PC está a la vista (no escondido en Grupo).
    const canPass = g && g.iAmHost && g.members.some((m) => !m.isMe && m.online && m.canHost);
    ctl = `${canPass ? `<button class="btn" data-a="handover" title="Lo pasa a la PC de un amigo sin perder nada">${icon('host', 16)}Pasar a otra PC</button>` : ''}${pauseBtn}${btn('restart', 'restart', 'Reiniciar', { disabled: busy || s.key === 'starting' || !!v.countdown })}${btn('stop', 'stop', s.key === 'stopping' ? 'Deteniendo…' : 'Detener', { disabled: busy || !!pendingOps[c.id] || !!v.countdown })}`;
  }
  const changed = state.lastState && state.lastState.id === c.id && state.lastState.key !== s.key;
  state.lastState = { id: c.id, key: s.key };
  const friendly = state.aliases?.items?.find((x) => x.id === c.id && x.inHosts && x.listening)?.address;
  const meta = [`${versionLabel(c)}${c.javaMajor ? ` · Java ${c.javaMajor}` : ''}`, ...(friendly ? [`<span class="mono">${esc(friendly)}</span>`] : [])];
  if (v.status === 'running') meta.push(`Encendido hace ${fmtUptime(v.startedAt)}`);
  if (s.detail && !OPS[s.key]) meta.push(esc(s.detail));
  el.innerHTML = `<div class="srv-head">
      <div class="srv-title"><div class="row" style="gap:14px">${hostedElsewhere ? srvLogo(v.logoUrl, 44) : `<button class="logo-btn" data-a="logo-edit" title="Cambiar el logo" aria-label="Cambiar el logo">${srvLogo(v.logoUrl, 44)}</button>`}<h1 class="ellipsis">${esc(c.name)}</h1></div><div class="srv-meta">${hostedElsewhere ? remoteStatePill(g) : stateHTML(v, true).replace('class="statepill"', `class="statepill${changed ? ' changed' : ''}"`)}${meta.map((m) => `<span>${m}</span>`).join('')}</div></div>
      <div class="ctl">${ctl}<button class="btn icon" data-a="refresh-now" title="Actualizar (la información se actualiza sola; esto la pide ya)" aria-label="Actualizar">${icon('refresh', 16)}</button><button class="btn icon" data-a="folder" data-which="server" title="Abrir la carpeta del servidor" aria-label="Abrir la carpeta del servidor">${icon('folder', 16)}</button></div></div>
    ${v.countdown ? `<div class="countdown" role="status"><div class="row"><span class="num" id="cd-num">${cdLeft(v.countdown)}</span><div><b>${v.countdown.kind === 'restart' ? 'El servidor se reinicia' : 'El servidor se detiene'} en <span id="cd-txt">${cdLeft(v.countdown)}</span> segundos</b><div class="sm t2">Los jugadores ven la cuenta regresiva en el chat. El mundo se guarda antes de cerrar.</div></div></div>
      <div class="btns"><button class="btn s" data-a="cd-cancel" data-id="${id}">Cancelar</button><button class="btn s pri" data-a="cd-now" data-id="${id}" data-kind="${esc(v.countdown.kind)}">${v.countdown.kind === 'restart' ? 'Reiniciar ya' : 'Detener ya'}</button></div></div>` : ''}
    ${!hostedElsewhere && !v.countdown && !(v.installing || (prog && !prog.done)) ? opStrip(v, s) : ''}
    ${v.installing || (prog && !prog.done) ? `<div class="card pad row" style="gap:14px"><span id="inst-ring">${pring(prog?.fraction || 0, 28, !prog)}</span><div class="grow stack" style="gap:6px"><div class="spread"><b>${esc(prog?.message || 'Preparando la instalación')}</b><span class="mono sm">${Math.round((prog?.fraction || 0) * 100)} %</span></div><div class="bar"><i style="width:${Math.round((prog?.fraction || 0) * 100)}%"></i></div></div></div>` : ''}
    ${g?.outgoingRequest ? `<div class="note">${SHAPES.ring}<div class="grow"><b>Le pediste a ${esc(g.outgoingRequest.hostName)} alojar este servidor</b><span class="sm t2">Le apareció un aviso en su 939 Host. La solicitud vence en ${fmtDuration(g.outgoingRequest.expiresInSecs)}.</span></div><button class="btn s" data-a="req-cancel" data-id="${id}">Cancelar</button></div>` : ''}
    ${g?.lastAnswer && !g.outgoingRequest ? `<div class="note ${g.lastAnswer.accepted ? '' : 'strong'}">${icon(g.lastAnswer.accepted ? 'check' : 'info')}<div class="grow"><b>${g.lastAnswer.accepted ? 'Solicitud aceptada' : 'Solicitud sin éxito'}</b><span class="sm t2">${esc(g.lastAnswer.message)}</span></div></div>` : ''}
    ${g?.incomingRequest ? `<div class="note strong">${pcAvatar(g.incomingRequest.symbol, 32)}<div class="grow"><b>${esc(g.incomingRequest.name)} quiere alojar este servidor</b><span class="sm t2">${g.incomingRequest.warnings.length ? `${g.incomingRequest.warnings.length === 1 ? '1 aviso' : `${g.incomingRequest.warnings.length} avisos`} para revisar antes de decidir.` : 'No vemos limitaciones importantes.'}</span></div><div class="btns"><button class="btn s" data-a="req-no" data-id="${id}">Rechazar</button><button class="btn s pri" data-a="req-review" data-id="${id}">Revisar</button></div></div>` : ''}
    ${(v.lastError || !c.installed) && !v.installing && !isActive(v) ? `<div class="note strong">${icon('alert')}<div class="grow"><b>${!c.installed ? 'La instalación no se completó' : 'El servidor se detuvo con un error'}</b><span class="sm t2">${esc(v.lastError || 'La instalación se interrumpió (por ejemplo, se cerró 939 Host mientras descargaba).')}</span></div>
      <div class="btns">${!c.installed ? `<button class="btn s pri" data-a="reinstall">Reintentar</button>` : `<button class="btn s" data-a="tab" data-v="console">Ver consola</button><button class="btn s pri" data-a="repair" data-id="${id}">${icon('wrench', 14)}Reparar</button>`}</div></div>` : ''}
    ${v.needsRestart && isActive(v) ? `<div class="note">${icon('restart')}<div class="grow"><b>Hay cambios que se aplican al reiniciar</b><span class="sm t2">Ajustes o mods nuevos quedan activos después de reiniciar el servidor.</span></div><button class="btn s" data-a="restart" data-id="${id}">Reiniciar</button></div>` : ''}`;
}
/* Operación en curso, bien visible: qué pasa, si hay que esperar y si algo falló. */
const OPS = {
  starting: (v) => ({ tone: 'cycle', title: v.phase ? `Iniciando · ${v.phase}` : 'Iniciando', text: 'Minecraft está cargando. Los jugadores pueden entrar cuando aparezca «Listo para jugar».' }),
  checking: () => ({ tone: 'cycle', title: 'Comprobando la conexión', text: '939 Host está consultando al servidor como lo hace Minecraft para confirmar que recibe jugadores.' }),
  saving: () => ({ tone: 'cycle', title: 'Guardando el mundo', text: 'Se escribe el mundo en el disco. No apagues la PC; los jugadores siguen conectados.' }),
  restarting: () => ({ tone: 'cycle', title: 'Reiniciando', text: 'Guardando, apagando y volviendo a encender. Tarda unos segundos.' }),
  stopping: () => ({ tone: 'halt', title: 'Deteniendo', text: 'Guardando el mundo y cerrando de forma ordenada.' }),
  paused: () => ({ tone: 'hold', title: 'Pausado', text: 'El mundo está congelado: no pasa el tiempo ni se mueven los mobs. Nadie se desconecta.', still: true }),
  unreachable: (v) => ({ tone: 'halt', title: 'El servidor no recibe conexiones', text: v.reachError ? `Dice estar encendido, pero la consulta falló: ${v.reachError}` : 'Dice estar encendido, pero no responde a Minecraft.', action: '<button class="btn s" data-a="reach-check" data-tone="cycle">Comprobar de nuevo</button>', still: true }),
};
function opStrip(v, s) {
  const f = OPS[s.key];
  if (!f) return '';
  const o = f(v);
  return `<div class="opstrip" data-tone="${o.tone}" role="status" aria-live="polite">${o.still ? `<span class="op-ic">${icon(s.key === 'paused' ? 'pause' : 'alert', 16)}</span>` : '<span class="op-spin" aria-hidden="true"></span>'}
    <div class="grow"><b>${esc(o.title)}</b><span class="sm t2">${esc(o.text)}</span></div>${o.action || ''}${o.still ? '' : '<span class="op-bar" aria-hidden="true"><i></i></span>'}</div>`;
}
function cdLeft(cd) { return Math.max(0, Math.ceil((new Date(cd.endsAt).getTime() - Date.now()) / 1000)); }
function tickCountdown() {
  const cd = state.server?.countdown;
  if (!cd) return;
  const n = cdLeft(cd);
  const a = $('#cd-num'), b = $('#cd-txt');
  if (a) a.textContent = n;
  if (b) b.textContent = n;
}

/* Detener o reiniciar: si hay jugadores, ofrece avisarles con una cuenta regresiva. */
async function stopFlow(id, kind) {
  let v = state.servers.find((s) => s.config.id === id) || (state.server?.config.id === id ? state.server : null);
  try { v = await invoke('get_server', { id }); } catch { /* usar lo que hay */ }
  const players = v && v.status === 'running' ? v.players : [];
  let seconds = 0;
  if (players.length) {
    const names = players.length <= 3 ? players.map(esc).join(', ').replace(/, ([^,]*)$/, ' y $1') : `${esc(players.slice(0, 2).join(', '))} y ${players.length - 2} más`;
    const verb = kind === 'restart' ? 'reiniciar' : 'detener';
    const r = await dialog({
      title: kind === 'restart' ? 'Reiniciar con jugadores conectados' : 'Detener con jugadores conectados',
      body: `<p>Hay <b>${players.length === 1 ? '1 jugador conectado' : `${players.length} jugadores conectados`}</b> (${names}). 939 Host guarda el mundo antes de cerrar: no se pierde nada.</p><p class="sm">Con aviso, ven una cuenta regresiva en el chat y pueden terminar lo que están haciendo.</p>`,
      buttons: [{ label: `${kind === 'restart' ? 'Reiniciar' : 'Detener'} ahora`, value: 'now' }, { label: `Avisar y ${verb} en 30 s`, value: 'warn', kind: 'pri' }],
    });
    if (!r) return;
    seconds = r === 'warn' ? 30 : 0;
  }
  const cmd = kind === 'restart' ? 'restart_server_warned' : 'stop_server_warned';
  if (!seconds) toast(kind === 'restart' ? 'Reiniciando…' : 'Guardando y deteniendo…');
  invoke(cmd, { id, seconds }).then((ok) => { if (ok && seconds) toast(kind === 'restart' ? 'Reiniciando…' : 'Guardando y deteniendo…'); }).catch(fail);
  setTimeout(() => { if (state.route === 'server') refreshServer(); else if (state.route === 'servers') routes.servers(); }, 400);
}
A['req-send'] = async (el) => {
  el.disabled = true;
  try { const host = await invoke('host_request_send', { id: el.dataset.id }); toast(`Solicitud enviada a ${host}`); } catch (e) { fail(e); }
  refreshServer();
};
A['req-cancel'] = async (el) => {
  el.disabled = true;
  try { await invoke('host_request_cancel', { id: el.dataset.id }); toast('Solicitud cancelada'); } catch (e) { fail(e); }
  refreshServer();
};
A.restart = (el) => stopFlow(el.dataset.id || state.params.id, 'restart');
A.pause = async (el) => { el.disabled = true; el.setAttribute('aria-busy', 'true'); try { await invoke('pause_server', { id: el.dataset.id }); toast('Mundo en pausa. Los jugadores siguen conectados.'); } catch (e) { fail(e); } refreshServer(); };
A.resume = async (el) => { el.disabled = true; el.setAttribute('aria-busy', 'true'); try { await invoke('resume_server', { id: el.dataset.id }); toast('Mundo reanudado'); } catch (e) { fail(e); } refreshServer(); };
A['cd-cancel'] = async (el) => { try { await invoke('cancel_countdown', { id: el.dataset.id }); toast('Cancelado: el servidor sigue encendido'); } catch (e) { fail(e); } refreshServer(); };
A['cd-now'] = async (el) => {
  const id = el.dataset.id;
  try { await invoke('cancel_countdown', { id }); } catch { /* ya terminó */ }
  invoke(el.dataset.kind === 'restart' ? 'restart_server_warned' : 'stop_server_warned', { id, seconds: 0 }).catch(fail);
  setTimeout(refreshServer, 400);
};
A.reinstall = async () => {
  if (!(await dialog({ title: 'Reinstalar archivos del servidor', body: '<p>Se vuelven a descargar y verificar el servidor y Java. El mundo, la configuración y las copias no se tocan.</p>', confirm: 'Reinstalar' }))) return;
  try { await invoke('reinstall_server', { id: state.params.id }); toast('Reinstalando…'); refreshServer(); } catch (e) { fail(e); }
};

A['reach-check'] = async (el) => {
  el.setAttribute('aria-busy', 'true');
  try { await invoke('server_check_connection', { id: state.params.id }); } catch (e) { fail(e); }
  setTimeout(() => el.removeAttribute('aria-busy'), 800);
};
A['issue-ok'] = async () => { try { await invoke('server_clear_join_issue', { id: state.params.id }); refreshServer(); } catch (e) { fail(e); } };

/* ───────── Resumen ───────── */
let remoteStatsTimer = null;
tabDraw.summary = async (el) => {
  if (!state.aliases) await loadAliases();
  const v = state.server, c = v.config;
  const running = v.status === 'running';
  const gg = state.share?.enabled ? state.share.group : null;
  const remoteHost = gg && !gg.iAmHost && gg.lease?.state === 'hosting' && !isActive(v) ? (gg.members.find((m) => m.isHost)?.name || gg.lease.hostName) : null;
  const ji = v.joinIssue;
  // Lo aloja otra PC: las cifras son las reales de esa PC (llegan por el grupo cada ~5 s).
  const rs = remoteHost ? gg.hostState?.stats : null;
  clearTimeout(remoteStatsTimer);
  if (remoteHost) remoteStatsTimer = setTimeout(() => { if (state.route === 'server' && state.tab === 'summary' && state.params.id === c.id) refreshServer(); }, 5000);
  const mspt = rs ? rs.mspt : v.mspt, p95 = rs ? rs.msptP95 : v.msptP95, mem = rs ? rs.memoryMb : v.memoryUsedMb;
  const tps = rs ? rs.tps : v.tps;
  const nPlayers = rs ? rs.playerNames.length : running ? v.players.length : null;
  el.innerHTML = `<div class="stack" style="gap:16px">
    ${ji ? `<div class="issue" role="status">${icon('alert', 18)}<div class="stack" style="gap:4px"><b>${esc(ji.title)}</b><span class="sm t2">${esc(ji.detail)}</span><span class="mono" title="Línea de la consola del servidor">${esc(ji.logLine)}</span></div>
      <div class="btns">${c.loader !== 'vanilla' ? `<button class="btn s" data-a="tab" data-v="mods">${icon('box', 14)}Mods del servidor</button>` : ''}<button class="btn s quiet" data-a="issue-ok">Entendido</button></div></div>` : ''}
    <div class="kpis">
      <div class="card kpi"><span class="l">Jugadores</span><span class="v">${nPlayers ?? '—'}<small>de ${rs?.maxPlayers || c.maxPlayers}</small></span>${rs?.playerNames?.length ? `<span class="xs t3 ellipsis">${esc(rs.playerNames.join(', '))}</span>` : ''}</div>
      <div class="card kpi"><span class="l">${mspt != null ? 'Tiempo por tick' : 'Ticks por segundo'}</span><span class="v">${mspt != null ? `${mspt.toFixed(1).replace('.', ',')}<small>ms${p95 != null ? ` · p95 ${p95.toFixed(1).replace('.', ',')}` : ''}${tps != null ? ` · ${tps.toFixed(1).replace('.', ',')} TPS` : ''}</small>` : tps != null ? `${tps.toFixed(1).replace('.', ',')}<small>TPS de 20</small>` : '—'}</span><span class="xs t3">${mspt == null && tps == null ? 'Se mide a los pocos segundos de encenderse' : (mspt ?? 0) < 40 && (tps ?? 20) >= 19.5 ? 'Fluido' : (mspt ?? 0) < 50 && (tps ?? 20) >= 18 ? 'Al límite' : 'Con demoras'}</span></div>
      <div class="card kpi"><span class="l">Memoria${rs?.cpuPct != null ? ' · CPU' : ''}</span><span class="v">${mem != null ? fmtMB(mem) : '—'}<small>en uso · ${fmtMB(rs?.memoryMaxMb || c.memoryMb)} asignados${rs?.cpuPct != null ? ` · CPU ${Math.round(rs.cpuPct)} %` : ''}</small></span>${mem != null ? `<div class="bar"><i style="width:${Math.min(100, Math.round(mem / (rs?.memoryMaxMb || c.memoryMb) * 100))}%"></i></div>` : ''}${rs ? `<span class="xs t3">En la PC de ${esc(remoteHost)}${rs.uptimeSecs != null ? ` · encendido hace ${fmtDuration(rs.uptimeSecs)}` : ''}${gg.hostState?.rttMs != null ? ` · ${gg.hostState.rttMs} ms hasta esa PC` : ''}</span>` : ''}</div>
      <div class="card kpi"><span class="l">Mundo</span><span class="v">${fmtMB(v.worldSizeMb)}</span><span class="xs t3">${DIFF[c.difficulty] || c.difficulty} · ${MODE[c.gamemode] || c.gamemode}</span></div>
    </div>
    <div class="grid2">
      <div class="stack" style="gap:16px">
        <div class="card pad stack"><div class="spread"><h2>Conexión</h2>${running ? `<button class="btn s quiet" data-a="reach-check" data-tone="cycle">${icon('sync', 14)}Comprobar</button>` : ''}</div>
          <div>
          <div class="kv"><span class="k">Servidor</span>${!running ? `<span class="chk">${isActive(v) ? 'Arrancando' : 'Detenido'}</span>`
            : v.reach === 'ok' ? `<span class="chk ok">Listo · Minecraft ${esc(v.reachInfo?.version || c.mcVersion)} responde en ${v.reachInfo?.latencyMs ?? '–'} ms</span>`
            : v.reach === 'fail' ? `<span class="chk bad" title="${esc(v.reachError || '')}">No atiende conexiones</span>`
            : '<span class="chk wait">Comprobando que reciba jugadores…</span>'}</div>
          <div class="kv"><span class="k">Para entrar hace falta</span><span class="stack" style="gap:6px;align-items:flex-end"><span class="ta-r">Minecraft <b>${esc(c.mcVersion)}</b>${c.loader === 'vanilla' ? ' sin mods' : ` con ${loaderName(c.loader)}${v.modsCount ? ` y los mismos ${v.modsCount} mods` : ' (el servidor no tiene mods)'}`}</span>${profileButton(c, v)}</span></div>
          ${addrList(c)}</div>${copyAllBtn(c)}</div>
        <div class="card pad stack"><h2>Identidad del servidor</h2>
          <p class="sm t2" style="margin:0">Identifica a este servidor en todas las PCs del grupo. No depende de la IP: sigue siendo el mismo aunque cambie la PC anfitriona.</p>
          <div class="addr"><span>${esc(c.identity.accessCode)}</span><button class="btn s" data-a="copy" data-text="${esc(c.identity.accessCode)}">${icon('copy', 14)}Copiar</button></div></div>
      </div>
      <div class="stack" style="gap:16px">
        <div class="card"><div class="card-head"><h2>Conectados ahora</h2>${running ? '<span class="live"><span class="dot"></span>En vivo</span>' : ''}</div>
          ${running && v.players.length ? `<div class="list">${v.players.map((p) => `<button class="li" data-a="open-player" data-name="${esc(p)}"><span class="avatar" data-skin="${esc(p)}">${esc(initials(p))}</span><span class="grow b">${esc(p)}</span>${icon('chev', 16)}</button>`).join('')}</div>`
            : `<div class="pad sm t2">${remoteHost ? `Se está jugando en la PC de <b>${esc(remoteHost)}</b>. Entrá con la dirección del grupo (pestaña Grupo).` : running ? 'No hay nadie conectado.' : 'El servidor está detenido.'}</div>`}</div>
        <div class="card pad stack"><div class="spread"><h2>Configuración</h2><button class="btn s ghost" data-a="tab" data-v="settings">Editar${icon('chev', 14)}</button></div>
          <div><div class="kv"><span class="k">Distancias</span><span>${c.viewDistance} de visión · ${c.simulationDistance} de simulación</span></div>
          <div class="kv"><span class="k">Lista blanca</span><span>${c.whitelist ? 'Activada' : 'Desactivada'}</span></div>
          <div class="kv"><span class="k">Cuentas</span><span>${c.onlineMode ? 'Verificadas con Mojang' : 'Sin verificar'}</span></div>
          <div class="kv"><span class="k">Java</span><span>${{ balanced: 'Equilibrado (G1)', lowlatency: 'Baja latencia (ZGC)', custom: 'Personalizado' }[c.jvmProfile] || c.jvmProfile}</span></div></div></div>
      </div></div></div>`;
  paintSkins(el);
};
tabRefresh.summary = () => { const el = $('#srv-tab'); if (el) tabDraw.summary(el); };
A['open-player'] = (el) => { state.playerSel = el.dataset.name; openTab('players'); };

/* ───────── Mundo ───────── */
tabDraw.world = async (el) => {
  const c = state.server.config;
  const w = await invoke('world_info', { id: c.id });
  const active = isActive(state.server);
  el.innerHTML = `<div class="stack" style="gap:16px">
    <div class="kpis">
      <div class="card kpi"><span class="l">Tamaño</span><span class="v">${fmtMB(w.sizeBytes / 1048576)}</span></div>
      <div class="card kpi"><span class="l">Dimensiones</span><span class="v" style="font-size:16px">${w.dimensions.length ? esc(w.dimensions.join(' · ')) : '—'}</span></div>
      <div class="card kpi"><span class="l">Jugadores con datos</span><span class="v">${w.playersData}</span></div>
      <div class="card kpi"><span class="l">Semilla</span><span class="v mono" style="font-size:14px;overflow-wrap:anywhere">${esc(w.seed || c.levelSeed || '—')}</span></div>
    </div>
    ${c.loader !== 'vanilla' ? await (async () => { try { const ml = await invoke('mods_list', { id: c.id, online: false }); return hasChunky(ml) ? chunkyHTML(c.id) : ''; } catch { return ''; } })() : ''}
          </details>
    ${!w.exists ? `<div class="note">${icon('info')}<div class="grow"><b>Todavía no hay mundo</b><span class="sm t2">Se genera la primera vez que inicies el servidor.</span></div></div>` : ''}
    <div class="card list">
      <div class="li"><span class="srv-ic">${icon('folder')}</span><div class="grow"><b>Abrir la carpeta del mundo</b><div class="sm t2">«${esc(w.levelName)}» dentro de la carpeta del servidor.</div></div><button class="btn s" data-a="folder" data-which="world">Abrir</button></div>
      <div class="li"><span class="srv-ic">${icon('upload')}</span><div class="grow"><b>Reemplazar por una copia de otro mundo</b><div class="sm t2">Se copia; el original no se modifica. El mundo actual va a la Papelera de 939 Host.</div></div><button class="btn s" data-a="import-world" ${active ? 'disabled title="Detené el servidor primero"' : ''}>Elegir…</button></div>
      <div class="li"><span class="srv-ic">${icon('clock')}</span><div class="grow"><b>Volver a un momento anterior</b><div class="sm t2">Los puntos de restauración están en Copias.</div></div><button class="btn s" data-a="tab" data-v="backups">Ver copias</button></div>
      <div class="li"><span class="srv-ic">${icon('globe')}</span><div class="grow"><b>Empezar un mundo nuevo</b><div class="sm t2">El actual queda guardado como punto de restauración y en la Papelera.</div></div><button class="btn s" data-a="world-new" ${active ? 'disabled title="Detené el servidor primero"' : ''}>Mundo nuevo…</button></div>
    </div></div>`;
};
A['import-world'] = async () => {
  if (isActive(state.server)) { toast('Detené el servidor antes de reemplazar el mundo.', 'error'); return; }
  const path = await TAURI.dialog.open({ directory: true, title: 'Elegí la carpeta del mundo (la que tiene level.dat)' });
  if (!path) return;
  try { await invoke('validate_world', { path }); } catch (e) { fail(e); return; }
  if (!(await dialog({ title: 'Reemplazar el mundo', body: `<p>Se copia <span class="mono sm">${esc(path)}</span> al servidor. El original no se modifica. El mundo actual va a la Papelera de 939 Host.</p>`, confirm: 'Copiar mundo' }))) return;
  try { const mb = await invoke('import_world', { id: state.params.id, path }); toast(`Mundo copiado (${fmtMB(mb)})`); } catch (e) { fail(e); }
  drawTab();
};
A['world-new'] = async () => {
  const name = state.server.config.name;
  if (isActive(state.server)) { toast('Detené el servidor primero.', 'error'); return; }
  let seed = '';
  const ok = await dialog({ title: 'Empezar un mundo nuevo', body: '<p>El mundo actual se guarda como punto de restauración y se mueve a la Papelera. Al iniciar, se genera uno nuevo.</p><label class="field">Semilla <span class="hint">Vacío = la configurada</span><input class="input mono" id="wn-seed" maxlength="64"></label>', confirm: 'Crear mundo nuevo', requireText: name, onMount: (d) => d.querySelector('#wn-seed').addEventListener('input', (e) => { seed = e.target.value; }) });
  if (!ok) return;
  try { await invoke('world_new', { id: state.params.id, seed: seed.trim() || null, confirmName: name }); toast('Listo: el próximo inicio genera un mundo nuevo'); } catch (e) { fail(e); }
  drawTab();
};

/* ───────── Copias ───────── */
tabDraw.backups = async (el) => {
  const id = state.params.id, c = state.server.config;
  const [snaps, zips, use] = await Promise.all([invoke('snapshots_list', { id }), invoke('list_backups', { id }), invoke('storage_usage', { id }).catch(() => null)]);
  const prot = new Set(use?.protected || []);
  const running = state.server.status === 'running';
  const st = snaps.stats;
  const KIND = { auto: 'Automático', manual: 'Manual', seguridad: 'Seguridad', local: 'Copia local' };
  const groups = {};
  for (const s of snaps.items) { const d = new Date(s.createdAt).toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }); (groups[d] = groups[d] || []).push(s); }
  el.innerHTML = `<div class="stack" style="gap:16px">
    <div class="kpis">
      <div class="card kpi"><span class="l">Puntos de restauración</span><span class="v">${st.snapshots}</span></div>
      <div class="card kpi"><span class="l">Espacio que ocupan</span><span class="v">${fmtMB(st.storeBytes / 1048576)}</span><span class="xs t3">Equivale a copias de ${fmtMB(st.logicalBytes / 1048576)}</span></div>
      <div class="card kpi"><span class="l">Automático cada</span><span class="v">${c.restoreIntervalMin}<small>min</small></span><span class="xs t3">Con el servidor encendido</span></div>
      <div class="card kpi"><span class="l">Copias .zip</span><span class="v">${zips.length}</span></div>
    </div>
    ${use ? `<div class="card pad stack" style="gap:8px"><div class="spread"><b>Espacio de copias de este servidor</b><span class="sm mono">${fmtMB(use.totalBytes / 1048576)} de ${fmtMB(use.capBytes / 1048576)}</span></div><div class="bar"><i style="width:${Math.min(100, Math.round(use.totalBytes / use.capBytes * 100))}%"></i></div><span class="xs t3">Al pasar el tope se liberan los puntos automáticos más viejos (y copias de seguridad de más de 7 días). Nunca las copias manuales, las protegidas ni el punto más reciente. El tope se cambia en Configuración.</span></div>` : ''}
    <div class="card pad stack"><div class="spread"><h2>Crear un punto ahora</h2><span class="sm t3">${running ? 'Nadie se desconecta: pausa el guardado unos milisegundos.' : 'Guarda solo lo que cambió desde el último punto.'}</span></div>
      <div class="row"><input class="input" id="snap-label" placeholder="Nombre (opcional), por ejemplo: antes del jefe" maxlength="80" style="max-width:420px"><button class="btn pri" data-a="snap-take">${icon('plus', 16)}Crear punto</button></div></div>
    <div class="card">${snaps.items.length ? Object.entries(groups).map(([day, items]) => `<div class="sec" style="padding:14px 20px 6px">${esc(day)}</div><div class="list">
      ${items.map((s) => `<div class="li"><span class="mono" style="width:52px;white-space:nowrap">${new Date(s.createdAt).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })}</span>
        <div class="grow"><div class="row" style="gap:8px"><b class="ellipsis">${esc(s.label)}</b><span class="chip s">${KIND[s.kind] || esc(s.kind)}</span>${prot.has(`snap:${s.id}`) ? '<span class="chip s fill">Protegido</span>' : ''}</div><div class="sm t3">+${fmtMB(s.newBytes / 1048576)} nuevos · mundo de ${fmtMB(s.totalBytes / 1048576)} · ${s.fileCount} archivos</div></div>
        <div class="btns"><button class="btn s icon ghost" data-a="copy-protect" data-key="snap:${esc(s.id)}" data-on="${prot.has(`snap:${s.id}`) ? '0' : '1'}" title="${prot.has(`snap:${s.id}`) ? 'Protegido: no se borra solo (tocá para quitar la protección)' : 'Proteger: que nunca se borre solo'}" aria-pressed="${prot.has(`snap:${s.id}`)}">${icon('shield', 15)}</button><button class="btn s ghost" data-a="copy-verify" data-key="snap:${esc(s.id)}">Verificar</button><button class="btn s" data-a="snap-restore" data-snap="${esc(s.id)}">Restaurar</button><button class="btn s icon ghost" data-tone="danger" data-a="snap-delete" data-snap="${esc(s.id)}" aria-label="Borrar punto">${icon('trash', 15)}</button></div></div>`).join('')}</div>`).join('')
      : `<div class="pad sm t2">Todavía no hay puntos. Con el servidor encendido se crea uno cada ${c.restoreIntervalMin} minutos; también podés crear uno ahora.</div>`}</div>
    <p class="xs t3" style="margin:0">Se conservan todos los de las últimas 6 h, uno por hora durante 2 días, uno por día durante 14 días y uno por semana durante 8 semanas. Los manuales no se borran solos.</p>
    <div class="card pad stack"><div class="spread"><div><h2>Copias completas (.zip)</h2><p class="sm t2" style="margin:2px 0 0">Un archivo independiente con el mundo y la configuración, para guardarlo afuera o compartirlo.</p></div>
      <div class="btns"><button class="btn" data-a="backup">${icon('download', 16)}Crear copia .zip</button><button class="btn icon ghost" data-a="folder" data-which="backups" aria-label="Abrir carpeta de copias">${icon('folder', 16)}</button></div></div>
      ${zips.length ? `<div>${zips.map((b) => `<div class="kv"><span class="ellipsis">${esc(fmtDate(b.createdAt))} · ${esc(b.label)} <span class="mono sm t3">${fmtMB(b.sizeMb)}</span></span><span class="btns"><button class="btn s icon ghost" data-a="copy-protect" data-key="zip:${esc(b.file)}" data-on="${prot.has(`zip:${b.file}`) ? '0' : '1'}" title="${prot.has(`zip:${b.file}`) ? 'Protegida' : 'Proteger'}" aria-pressed="${prot.has(`zip:${b.file}`)}">${icon('shield', 15)}</button><button class="btn s ghost" data-a="copy-verify" data-key="zip:${esc(b.file)}">Verificar</button><button class="btn s" data-a="restore" data-file="${esc(b.file)}">Restaurar</button><button class="btn s icon ghost" data-tone="danger" data-a="del-backup" data-file="${esc(b.file)}" aria-label="Borrar copia">${icon('trash', 15)}</button></span></div>`).join('')}</div>` : ''}
    </div></div>`;
};
A['snap-take'] = async (el) => {
  el.disabled = true;
  try { const i = await invoke('snapshot_take', { id: state.params.id, label: $('#snap-label').value }); toast(`Punto creado: ${fmtMB(i.newBytes / 1048576)} nuevos`); } catch (e) { fail(e); }
  drawTab();
};
A['snap-restore'] = async (el) => {
  if (isActive(state.server)) { toast('Detené el servidor antes de restaurar.', 'error'); return; }
  if (!(await dialog({ title: 'Restaurar este punto', body: '<p>Antes de restaurar, 939 Host guarda el estado actual como punto de «Seguridad» y aparta el mundo actual en la Papelera. Se puede deshacer restaurando ese punto.</p>', confirm: 'Restaurar' }))) return;
  try { await invoke('snapshot_restore', { id: state.params.id, snapId: el.dataset.snap }); toast('Punto restaurado'); } catch (e) { fail(e); }
  drawTab();
};
A['snap-delete'] = async (el) => {
  if (!(await dialog({ title: 'Borrar punto de restauración', body: '<p>Se borra este punto. Los datos que comparte con otros puntos se conservan.</p>', confirm: 'Borrar' }))) return;
  try { await invoke('snapshot_delete', { id: state.params.id, snapId: el.dataset.snap }); } catch (e) { fail(e); }
  drawTab();
};
A.backup = async (el) => {
  el.disabled = true; el.textContent = 'Creando…';
  try { await invoke('create_backup', { id: state.params.id, label: 'Copia completa' }); toast('Copia .zip creada'); } catch (e) { fail(e); }
  drawTab();
};
A.restore = async (el) => {
  if (isActive(state.server)) { toast('Detené el servidor antes de restaurar.', 'error'); return; }
  if (!(await dialog({ title: 'Restaurar esta copia', body: '<p>Antes de restaurar, 939 Host guarda el estado actual como copia «Antes de restaurar» y aparta el mundo actual en la Papelera. Se puede deshacer.</p>', confirm: 'Restaurar' }))) return;
  try { await invoke('restore_backup', { id: state.params.id, file: el.dataset.file }); toast('Copia restaurada'); } catch (e) { fail(e); }
  drawTab();
};
A['del-backup'] = async (el) => {
  if (!(await dialog({ title: 'Borrar copia', body: '<p>Este archivo se elimina del disco y no se puede recuperar.</p>', confirm: 'Borrar' }))) return;
  try { await invoke('delete_backup', { id: state.params.id, file: el.dataset.file }); } catch (e) { fail(e); }
  drawTab();
};

/* ───────── Grupo ───────── */
// Lo que ve la persona: administradora (responsable del servidor) y amigos. «Puede alojar» es un
// detalle del amigo (guarda una copia y puede ser la PC que lo ejecuta).
const ROLE = { propietario: 'Administrador', coanfitrion: 'Amigo · puede alojar', jugador: 'Amigo' };
tabDraw.group = async (el) => {
  const st = await invoke('share_status', { id: state.params.id });
  state.share = st;
  const g = st.group;
  const head = `<div class="card pad"><label class="switch"><div class="grow"><b>Compartir con el grupo</b><span class="sm t2">Tus amigos juegan desde sus casas sin abrir puertos, y el servidor puede pasar de una PC a otra sin perder progreso. ${st.privateMode ? 'Modo privado activo: esta PC se conecta solo por relay y ninguna otra PC del grupo ve su IP (el relay ve la IP y el volumen, no el contenido).' : `Conexión directa cifrada${st.relays ? '; relays públicos gratuitos solo como último recurso' : ' (relays públicos desactivados en Configuración)'}.`}</span></div><input type="checkbox" id="share-toggle" ${st.enabled ? 'checked' : ''}></label></div>`;
  // Invitar a amigos de 939 Host es directo (sin copiar códigos); el código queda para quien
  // todavía no es amigo.
  const inviteBtns = `<div class="btns"><button class="btn pri" data-a="invite-friends">${icon('friends', 16)}Invitar amigos</button><button class="btn" data-a="invite" data-role="coanfitrion">${icon('link', 16)}Invitar con un código</button></div>`;
  if (!st.enabled || !g) {
    el.innerHTML = `<div class="stack" style="gap:16px">${head}
      <div class="grid2"><div class="card pad stack">${icon('friends', 22)}<h2>Coanfitrión</h2><p class="sm t2" style="margin:0">Guarda una copia sincronizada y puede hostear el servidor cuando tu PC no esté.</p></div>
      <div class="card pad stack">${icon('user', 22)}<h2>Jugador</h2><p class="sm t2" style="margin:0">Entra a jugar con una dirección fija. No guarda copia ni hostea.</p></div></div>
      ${inviteBtns}</div>`;
  } else {
    const l = g.lease;
    const hostName = l ? (l.host === g.me ? 'Esta PC' : (l.hostName || 'otra PC')) : '—';
    const hostState = !l ? '' : l.state === 'released' ? 'libre: nadie lo está hosteando' : g.hostOnline ? 'en línea' : 'no responde';
    const online = g.members.filter((m) => m.online).length;
    const eligible = g.members.filter((m) => !m.isMe && m.online && m.canHost);
    el.innerHTML = `<div class="stack" style="gap:16px">${head}${ownerOfferHTML(g)}
      <div class="grid2"><div class="stack" style="gap:16px">
        <div class="card pad stack"><h2>Dirección para jugar</h2>
          <div class="addr"><span>127.0.0.1:${st.routePort}</span><button class="btn s" data-a="copy" data-text="127.0.0.1:${st.routePort}" data-msg="Dirección copiada">${icon('copy', 14)}Copiar</button></div>
          <p class="sm t2" style="margin:0">Desde cualquier PC del grupo. No cambia aunque cambie la PC anfitriona.</p></div>
        <div class="card pad stack"><h2>Anfitrión</h2>
          ${g.busy ? `<div class="note">${SHAPES.ring}<div class="grow"><b>${esc(g.busy)}…</b></div></div>` : ''}
          ${g.fenced ? `<div class="note strong">${icon('alert')}<div class="grow"><b>Servidor detenido en esta PC por seguridad</b><span class="sm t2">Se perdió el contacto con el grupo u otra PC tomó el servidor. Tu copia quedó como punto de seguridad.</span></div></div>` : ''}
          <p class="sm t2" style="margin:0">939 Host elige solo la mejor PC cuando hace falta. ${g.iAmHost ? 'Cualquier coanfitrión puede pedirte alojarlo: te va a llegar un aviso para aceptar o rechazar.' : 'Si querés alojarlo desde esta PC, pedíselo a la anfitriona: ella decide.'}</p>
          <div><div class="kv"><span class="k">Ahora</span><span><b>${esc(hostName)}</b>${l ? ` <span class="sm t3">· ${esc(hostState)} · época ${l.epoch}</span>` : ''}</span></div>
          ${g.myLatest ? `<div class="kv"><span class="k">Último estado en esta PC</span><span>${esc(ago(g.myLatest.createdAt))}</span></div>` : ''}</div>
          <div class="btns">
            ${g.iAmHost ? `<button class="btn" data-a="handover" ${eligible.length ? '' : 'disabled title="No hay otra PC coanfitriona conectada"'}>${icon('restart', 16)}Pasar a otra PC…</button><button class="btn" data-a="release">Guardar y soltar</button>` : ''}
            ${!g.iAmHost && g.hasCopy && l && l.state === 'hosting' && g.hostOnline && !g.outgoingRequest ? `<button class="btn pri" data-a="req-send" data-id="${esc(state.params.id)}" ${g.canRequest?.Ok !== undefined ? '' : `disabled title="${esc(g.canRequest?.Err || '')}"`}>${icon('host', 16)}Solicitar ser anfitrión</button>` : ''}
            ${g.outgoingRequest ? `<span class="row sm" style="gap:8px">${SHAPES.ring}Esperando a ${esc(g.outgoingRequest.hostName)}</span><button class="btn" data-a="req-cancel" data-id="${esc(state.params.id)}">Cancelar solicitud</button>` : ''}
            ${!g.iAmHost && g.hasCopy && l && l.state === 'hosting' && !g.hostOnline ? `<button class="btn" data-a="take-here">Recuperar aquí</button>` : ''}
            ${!g.iAmHost && g.hasCopy ? `<button class="btn ghost" data-a="group-sync">${icon('refresh', 16)}Sincronizar ahora</button>` : ''}
          </div>
          ${g.canStart && g.canStart.Err && !g.iAmHost ? `<p class="sm t3" style="margin:0">${esc(g.canStart.Err)}</p>` : ''}</div>
        <div class="card pad stack"><h2>Opciones</h2><div>
          <label class="switch"><div class="grow"><b>Recuperación automática</b><span class="sm t2">Si el anfitrión deja de responder, las PCs conectadas eligen otra por mayoría (hacen falta ${g.majority} de ${g.members.length}).${g.members.length < 3 ? ' Con dos PCs: si la anfitriona no responde por más de un minuto y esta PC tiene internet, lo levanta esta PC; si la otra vuelve, aparta su copia sin perderla.' : ''}</span></div><input type="checkbox" id="opt-failover" ${g.autoFailover ? 'checked' : ''}></label>
          <label class="switch"><div class="grow"><b>Pasar al salir</b><span class="sm t2">Al salir de 939 Host, pasar el servidor a otra PC conectada en vez de apagarlo.</span></div><input type="checkbox" id="opt-handover" ${g.handoverOnQuit ? 'checked' : ''}></label></div></div>
        ${rankingCard(g)}
      </div>
      <div class="stack" style="gap:16px">
        <div class="card"><div class="card-head"><h2>PCs del grupo</h2><span class="sm t3">${online} de ${g.members.length} conectadas</span></div><div class="list">
          ${g.members.map((m) => {
            const iOwn = g.members.find((x) => x.isMe)?.role === 'propietario';
            // Acciones secundarias de cada amigo en ⋮ (solo la administradora).
            const acts = '';
            const more = iOwn && !m.isMe && m.role !== 'propietario' ? `<button class="btn s icon ghost" data-a="member-menu" data-node="${esc(m.nodeId)}" aria-label="Opciones de ${esc(m.name)}" title="Permisos y opciones">${icon('kebab', 16)}</button>` : '';
            const off = (m.deny || []).length;
            return `<div class="li member">${pcAvatar(m.symbol, 32, m.isHost ? 'inv' : '', m.avatar)}<div class="grow" style="min-width:0">
              <div class="row wrap" style="gap:6px 8px"><b class="member-name" title="${esc(m.name)}">${esc(m.name || 'PC sin nombre')}</b>${m.isMe ? '<span class="sm t3">(vos)</span>' : ''}${m.isHost ? '<span class="chip s fill">Anfitrión</span>' : ''}<span class="chip s">${ROLE[m.role] || esc(m.role)}</span>${off ? `<span class="chip s" title="Permisos quitados por la administradora">${off === 1 ? '1 permiso quitado' : `${off} permisos quitados`}</span>` : ''}${m.mcOp ? `<span class="chip s" title="OP en Minecraft concedido por la propietaria">OP · ${esc(m.mcOp)}</span>` : ''}</div>
              <div class="sm t3">${m.online ? `${SHAPES.dot.replace('class="dot"', 'class="dot" style="display:inline-block;width:6px;height:6px;margin-right:4px"')}Conectada${m.path ? ` · ${m.path === 'relay' ? 'por relay' : 'directa'}${m.rttMs != null ? ` · ${m.rttMs} ms` : ''}` : ''}` : 'Desconectada'}${m.canHost ? ` · estado ${esc(ago(m.latestAt))}` : ''}</div>
              ${acts ? `<div class="row wrap member-acts">${acts}</div>` : ''}</div>
            ${m.isMe ? `<button class="btn s icon ghost" data-a="identity" title="Cambiar el nombre de esta PC" aria-label="Cambiar el nombre de esta PC">${icon('edit', 15)}</button>` : more}</div>`;
          }).join('')}</div>
          ${g.members.find((x) => x.isMe)?.role !== 'propietario' ? `<div class="spread" style="margin:12px 20px 16px"><span class="sm t2">Si salís, esta PC deja de participar y la propietaria te quita de la lista.</span><button class="btn s" data-a="group-leave" data-tone="halt">Salir del grupo</button></div>` : '<p class="sm t2" style="margin:12px 20px 16px">Los cambios del grupo los firma esta PC (propietaria): ninguna otra puede agregarse, quitar a otras ni declararse propietaria. Para irte, primero pasá la propiedad.</p>'}</div>
        <div class="card pad stack"><h2>Invitar</h2>${inviteBtns}
          ${st.invites.length ? `<div><div class="sec" style="margin:6px 0">Invitaciones sin usar</div>${st.invites.map((i) => `<div class="kv"><span>${ROLE[i.role] || 'Jugador'} <span class="sm t3">${esc(fmtDate(i.createdAt))}${i.expiresAt ? ` · vence ${esc(fmtDate(i.expiresAt))}` : ''}</span></span><button class="btn s ghost" data-a="invite-revoke" data-secret="${esc(i.secret)}">Revocar</button></div>`).join('')}</div>` : ''}</div>
        ${modsCard(st, g)}
        ${ownershipCard(st, g)}
      </div></div></div>`;
    const fo = $('#opt-failover', el), ho = $('#opt-handover', el);
    const opts = () => invoke('group_options', { id: state.params.id, autoFailover: fo.checked, handoverOnQuit: ho.checked }).then(() => toast('Opciones del grupo guardadas')).catch(fail);
    fo.addEventListener('change', opts);
    ho.addEventListener('change', opts);
  }
  $('#share-toggle', el).addEventListener('change', async (e) => {
    try { await invoke('share_set', { id: state.params.id, enabled: e.target.checked }); toast(e.target.checked ? 'Servidor compartido con el grupo' : 'Dejaste de compartir'); } catch (err) { fail(err); }
    drawTab();
  });
};
A.invite = async (el) => {
  const role = el.dataset.role || 'jugador';
  try {
    const ticket = await invoke('invite_create', { id: state.params.id, role, label: role });
    await dialog({ title: role === 'coanfitrion' ? 'Invitación de coanfitrión' : 'Invitación de jugador', body: `<div class="invite-card">${srvLogo(state.server.logoUrl, 48)}<div><b>${esc(state.server.config.name)}</b><div class="sm t2">${loaderName(state.server.config.loader)} ${esc(state.server.config.mcVersion)} · quien se una ve este logo en «Servidores de amigos»</div></div></div><p class="sm">${role === 'coanfitrion' ? 'La PC que la use guarda una copia sincronizada y puede hostear el servidor cuando esta no esté.' : 'La PC que la use puede jugar, pero no guarda copia ni hostea.'} Se pega en 939 Host → Servidores de amigos → Unirme. Sirve para una sola PC y vence en ${state.info.settings.inviteHours || 24} h; esta PC tiene que tener 939 Host abierto cuando la usen. Pasala por mensaje privado.</p><div class="addr"><span class="sm">${esc(ticket)}</span></div>`, confirm: 'Copiar y cerrar', cancel: null });
    try { await navigator.clipboard.writeText(ticket); toast('Código copiado'); } catch { /* sin portapapeles */ }
  } catch (e) { fail(e); }
  drawTab();
};
/* Mods que llegaron de otra PC: se cargan solo con la aprobación de la propietaria. */
function modsCard(st, g) {
  const owner = g.members.find((x) => x.isMe)?.role === 'propietario';
  const pend = st.pendingMods || [];
  if (!owner && !pend.length) return '';
  return `<div class="card pad stack"><h2>Mods de otras PCs</h2>
    ${pend.length ? `<div class="note strong">${icon('alert')}<div class="grow"><b>${pend.length} mod(s) esperan aprobación</b><span class="sm t2">Llegaron desde otra PC del grupo y quedaron en cuarentena: no se cargan hasta que la propietaria los apruebe. En Mods → Solicitudes está el análisis de cada uno.</span></div><button class="btn s" data-a="mods-requests">Revisar</button></div>` : '<p class="sm t2" style="margin:0">No hay mods esperando aprobación.</p>'}
    ${owner ? `<label class="switch"><div class="grow"><b>Confiar en las coanfitrionas</b><span class="sm t2">Apagado (recomendado): un mod que agrega o cambia otra PC no se ejecuta en ninguna PC hasta que lo apruebes. Encendido: se carga sin preguntar (salvo los que rechazaste).</span></div><input type="checkbox" id="mods-trust" ${st.trustCohostMods ? 'checked' : ''}></label>` : ''}</div>`;
}
A['mods-requests'] = async () => { md.goSub = 'requests'; await A.tab({ dataset: { v: 'mods' } }); };
main.addEventListener('change', async (e) => {
  if (e.target.id !== 'mods-trust' || state.route !== 'server') return;
  try { await invoke('mods_policy', { id: state.params.id, trustCohosts: e.target.checked }); toast('Política de mods guardada'); } catch (err) { fail(err); }
  drawTab();
});

/* Seguridad de la propiedad: código de recuperación y sucesora designada. */
function ownershipCard(st, g) {
  const me = g.members.find((x) => x.isMe);
  const owner = me?.role === 'propietario';
  const name = (id) => g.members.find((m) => m.nodeId === id)?.name || 'otra PC';
  const coh = g.members.filter((m) => m.role === 'coanfitrion');
  const succ = st.succession;
  const hours = (s) => Math.max(1, Math.ceil(s / 3600));
  const succNote = succ ? `<div class="note strong">${icon('alert')}<div class="grow"><b>${esc(name(succ[0]))} inició la sucesión de la propiedad</b><span class="sm t2">${succ[1] > 0 ? `Se puede completar en ${hours(succ[1])} h si la propietaria no la cancela.` : 'La espera terminó.'}</span></div>${owner ? '<button class="btn s" data-a="succ-cancel">Cancelar sucesión</button>' : ''}${succ[0] === g.me && succ[1] === 0 ? '<button class="btn s pri" data-a="succ-complete">Completar</button>' : ''}</div>` : '';
  if (owner) {
    return `<div class="card pad stack"><h2>Si perdés esta PC</h2>${succNote}
      <div class="kv"><span class="k">Código de recuperación</span><span>${st.recoverySet ? 'Configurado' : 'Sin configurar'}${st.recoveryPending ? ' · cambio pendiente (72 h)' : ''}</span></div>
      <div class="btns">${st.recoverySet ? `<button class="btn s" data-a="rec-rotate">Cambiar código</button><button class="btn s ghost" data-a="rec-reset">Perdí el código</button>${st.recoveryPending ? '<button class="btn s ghost" data-a="rec-finish">Aplicar código nuevo</button>' : ''}` : '<button class="btn s pri" data-a="rec-create">Crear código de recuperación</button>'}</div>
      <label class="field">Sucesora designada<select class="input" id="succ-sel"><option value="">Ninguna</option>${coh.map((m) => `<option value="${esc(m.nodeId)}" ${st.successor === m.nodeId ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>
      <p class="xs t3" style="margin:0">Con el código, cualquier PC del grupo puede recuperar la propiedad si perdés esta (esta PC queda fuera del grupo y se genera un código nuevo). La sucesora puede reemplazarte si dejás de responder, después de un aviso visible y 72 h en las que podés cancelar. Ninguna otra PC puede autodesignarse.</p></div>`;
  }
  const iAmSucc = st.successor === g.me;
  return `<div class="card pad stack"><h2>Propiedad del grupo</h2>${succNote}
    ${iAmSucc && !succ ? '<p class="sm t2" style="margin:0">Sos la sucesora designada. Si la propietaria deja de responder, podés iniciar la sucesión (72 h de espera con aviso al grupo).</p><div class="btns"><button class="btn s" data-a="succ-start">Iniciar sucesión</button></div>' : ''}
    <p class="sm t2" style="margin:0">Si la propietaria perdió su PC y te dio el código de recuperación, podés recuperar la propiedad en esta PC.</p>
    <div class="btns"><button class="btn s ghost" data-a="rec-use">Usar código de recuperación</button></div></div>`;
}
async function showCode(title, code) {
  await dialog({ title, confirm: 'Ya lo guardé', cancel: null, body: `<p>Guardalo fuera de esta PC (en papel o en un gestor de contraseñas). <b>Se muestra una sola vez</b>: 939 Host no lo guarda.</p><div class="addr"><span class="mono">${esc(code)}</span></div><p class="sm t2">Con este código, cualquier PC del grupo puede quedarse con la propiedad. No lo compartas.</p>` });
}
async function askCode(title, label) {
  let v = '';
  const ok = await dialog({ title, confirm: 'Continuar', body: `<label class="field">${label}<input class="input mono" id="rc-in" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-…"></label>`, onMount: (d) => { const i = d.querySelector('#rc-in'); i.focus(); i.addEventListener('input', () => { v = i.value.trim(); }); } });
  return ok ? v : null;
}
A['rec-create'] = async () => { try { await showCode('Código de recuperación', await invoke('recovery_create', { id: state.params.id })); } catch (e) { fail(e); } drawTab(); };
A['rec-rotate'] = async () => { const c = await askCode('Cambiar el código', 'Código actual'); if (!c) return; try { await showCode('Código de recuperación nuevo', await invoke('recovery_rotate', { id: state.params.id, current: c })); } catch (e) { fail(e); } drawTab(); };
A['rec-reset'] = async () => {
  if (!(await dialog({ title: 'Perdí el código', confirm: 'Pedir código nuevo', body: '<p>El código nuevo vale recién dentro de 72 h y todo el grupo lo ve. Así, si alguien usara esta PC sin permiso, quien tenga el código verdadero puede recuperar el grupo antes.</p>' }))) return;
  try { await showCode('Código nuevo (vale en 72 h)', await invoke('recovery_reset_request', { id: state.params.id })); } catch (e) { fail(e); } drawTab();
};
A['rec-finish'] = async () => { try { await invoke('recovery_reset_finish', { id: state.params.id }); toast('Código nuevo aplicado'); } catch (e) { fail(e); } drawTab(); };
A['rec-use'] = async () => {
  const c = await askCode('Recuperar la propiedad', 'Código de recuperación');
  if (!c) return;
  if (!(await dialog({ title: 'Recuperar la propiedad en esta PC', danger: true, confirm: 'Recuperar', body: '<p>Esta PC pasa a ser la propietaria. La propietaria anterior queda fuera del grupo y el código usado deja de servir. Mundos, copias e integrantes no cambian.</p>' }))) return;
  try { await showCode('Código de recuperación nuevo', await invoke('recovery_use', { id: state.params.id, code: c })); } catch (e) { fail(e); } refreshServer();
};
A['succ-start'] = async () => {
  if (!(await dialog({ title: 'Iniciar sucesión', confirm: 'Iniciar', body: '<p>Se avisa a todo el grupo. Si la propietaria no la cancela en 72 h, podés completarla y pasar a ser la propietaria.</p>' }))) return;
  try { await invoke('succession_start', { id: state.params.id }); toast('Sucesión iniciada'); } catch (e) { fail(e); } drawTab();
};
A['succ-cancel'] = async () => { try { await invoke('succession_cancel', { id: state.params.id }); toast('Sucesión cancelada'); } catch (e) { fail(e); } drawTab(); };
A['succ-complete'] = async () => { try { await invoke('succession_complete', { id: state.params.id }); toast('Ahora sos la propietaria'); } catch (e) { fail(e); } refreshServer(); };
main.addEventListener('change', async (e) => {
  if (e.target.id !== 'succ-sel' || state.route !== 'server') return;
  try { await invoke('successor_set', { id: state.params.id, nodeId: e.target.value || null }); toast(e.target.value ? 'Sucesora designada' : 'Sin sucesora'); } catch (err) { fail(err); }
  drawTab();
});
A['invite-revoke'] = async (el) => { try { await invoke('invite_revoke', { id: state.params.id, secret: el.dataset.secret }); toast('Invitación revocada'); } catch (e) { fail(e); } drawTab(); };
const PERMS = [['encender', 'Iniciar y detener el servidor'], ['jugadores', 'Administrar jugadores e inventarios'], ['ajustes', 'Cambiar ajustes, mods y archivos']];
A['invite-friends'] = async () => {
  const id = state.params.id;
  const v = await invoke('friends_view').catch(() => null);
  const inside = new Set((state.share?.group?.members || []).map((m) => m.nodeId));
  const fr = (v?.friends || []).filter((f) => !inside.has(f.node));
  if (!fr.length) {
    if (await dialog({ title: 'Invitar amigos', body: '<p>Todavía no tenés amigos en 939 Host para invitar (o ya están todos). Podés invitar con un código: la persona lo pega en 939 Host.</p>', confirm: 'Invitar con un código' })) A.invite({ dataset: { role: 'coanfitrion' } });
    return;
  }
  const pick = new Set(); let host = true;
  const ok = await dialog({ title: 'Invitar amigos', confirm: 'Enviar invitación',
    body: `<div class="stack" style="gap:6px;max-height:280px;overflow:auto">${fr.map((f) => `<label class="row" style="gap:10px"><input type="checkbox" data-if="${esc(f.node)}">${pcAvatar('', 30, '', f.avatar)}<span class="grow">${esc(f.name)}</span><span class="xs t3">${f.online ? 'En línea' : 'Desconectado'}</span></label>`).join('')}</div>
      <label class="switch" style="margin-top:10px"><div class="grow"><b>Pueden alojarlo en su PC</b><span class="hint">Guardan una copia y pueden ser la PC que lo ejecuta. Apagado: solo juegan.</span></div><input type="checkbox" id="if-host" checked></label>
      <p class="xs t3">A cada uno le llega por el chat una invitación propia, de un solo uso. Por defecto pueden iniciar, detener y administrar jugadores; lo cambiás después en ⋮.</p>`,
    onMount: (d) => { d.querySelectorAll('[data-if]').forEach((c) => c.addEventListener('change', () => { if (c.checked) pick.add(c.dataset.if); else pick.delete(c.dataset.if); })); d.querySelector('#if-host').addEventListener('change', (e) => { host = e.target.checked; }); } });
  if (!ok || !pick.size) return;
  try { const n = await invoke('group_invite_friends', { id, nodes: [...pick], canHost: host }); toast(n === 1 ? 'Invitación enviada' : `${n} invitaciones enviadas`); } catch (e) { fail(e); }
};
A['member-menu'] = async (el) => {
  const g = state.share?.group; const m = g?.members.find((x) => x.nodeId === el.dataset.node); if (!m) return;
  const deny = new Set(m.deny || []);
  const r = await dialog({ title: m.name, confirm: 'Guardar permisos',
    body: `<div class="row" style="gap:12px;margin-bottom:10px">${pcAvatar(m.symbol, 40, '', m.avatar)}<div><div class="sm">${ROLE[m.role] || ''}</div><div class="xs t3">${m.online ? 'Conectado' : 'Desconectado'}${m.mcOp ? ` · OP en Minecraft (${esc(m.mcOp)})` : ''}</div></div></div>
      <div class="stack" style="gap:8px">${PERMS.map(([k, l]) => `<label class="switch"><div class="grow"><b>${l}</b></div><input type="checkbox" data-perm="${k}" ${deny.has(k) ? '' : 'checked'}></label>`).join('')}</div>
      <p class="xs t3">Lo exclusivo de la administración (borrar el servidor, invitar o quitar personas, cambiar permisos, pasar la administración) no se puede dar.</p>
      <div class="row wrap" style="gap:6px;margin-top:10px">
        <button class="btn s ghost" data-mm="op">${m.mcOp ? 'Quitar OP en Minecraft' : 'Dar OP en Minecraft'}</button>
        <button class="btn s ghost" data-mm="transfer">Hacerlo administrador…</button>
        ${m.isHost ? '' : `<button class="btn s ghost" data-mm="remove" data-tone="halt">Quitar del servidor…</button>`}</div>`,
    onMount: (d) => {
      d.querySelectorAll('[data-perm]').forEach((c) => c.addEventListener('change', () => { if (c.checked) deny.delete(c.dataset.perm); else deny.add(c.dataset.perm); }));
      d.querySelectorAll('[data-mm]').forEach((b) => b.addEventListener('click', () => {
        d.querySelector('[data-dv="__cancel"]')?.click();
        const fake = { dataset: { node: m.nodeId, name: m.name, op: m.mcOp || '' } };
        setTimeout(() => A[{ op: 'member-op', transfer: 'member-transfer', remove: 'member-remove' }[b.dataset.mm]](fake), 50);
      }));
    } });
  if (!r) return;
  const before = [...(m.deny || [])].sort().join(','), after = [...deny].sort().join(',');
  if (before === after) return;
  try { await invoke('group_member_perms', { id: state.params.id, node: m.nodeId, deny: [...deny] }); toast(`Permisos de ${m.name} guardados`); } catch (e) { fail(e); }
  drawTab();
};
A['member-transfer'] = async (el) => {
  const id = state.server.config.id;
  if (!(await dialog({ title: `Pasar la propiedad a ${el.dataset.name}`, confirm: 'Pasar la propiedad', danger: true,
    body: `<p>${esc(el.dataset.name)} recibe una solicitud y tiene que aceptarla. Hasta entonces seguís siendo la propietaria; si la rechaza o no responde, no cambia nada.</p><p class="sm t2">Al aceptar, la transferencia la firma esta PC y la verifica cada PC del grupo: nunca queda sin propietaria ni con dos. Esta PC queda como integrante.</p>` }))) return;
  try { await invoke('group_transfer', { id, nodeId: el.dataset.node }); toast(`Solicitud enviada a ${el.dataset.name}: esperando que acepte`); } catch (e) { fail(e); }
  refreshServer();
};
A['owner-answer'] = async (el) => {
  const id = state.server.config.id, accept = el.dataset.v === '1';
  el.disabled = true;
  try { toast(await invoke('group_owner_answer', { id, accept })); } catch (e) { fail(e); }
  refreshServer();
};
A['owner-cancel'] = async () => {
  try { await invoke('group_owner_cancel', { id: state.server.config.id }); toast('Oferta retirada'); } catch (e) { fail(e); }
  refreshServer();
};
/* Transferencia de propiedad: solicitud recibida, enviada o resultado (estado real del backend). */
function ownerOfferHTML(g) {
  if (g.ownerOfferIn) return `<div class="note strong">${icon('host')}<div class="grow"><b>${esc(g.ownerOfferIn)} te ofrece la propiedad de este servidor</b><span class="sm t2">Si aceptás, vas a poder invitar, quitar PCs y administrar jugadores. Hasta que respondas no cambia nada.</span></div><button class="btn pri" data-a="owner-answer" data-v="1">Aceptar</button><button class="btn" data-a="owner-answer" data-v="0">Rechazar</button></div>`;
  if (g.ownerOfferOut) return `<div class="note">${SHAPES.ring}<div class="grow"><b>Esperando que ${esc(g.ownerOfferOut)} acepte la propiedad</b><span class="sm t2">Seguís siendo la propietaria hasta que acepte.</span></div><button class="btn" data-a="owner-cancel">Retirar</button></div>`;
  if (g.ownerResult) return `<div class="note">${g.ownerResult.accepted ? SHAPES.dot : SHAPES.tri}<div class="grow sm">${esc(g.ownerResult.message)}</div></div>`;
  return '';
}
A['group-leave'] = async () => {
  const id = state.server.config.id;
  if (!(await dialog({ title: 'Salir del grupo', confirm: 'Salir', danger: true, body: '<p>Esta PC deja de participar en este servidor: no lo vas a poder alojar ni ver su estado. Para volver necesitás una invitación nueva.</p>' }))) return;
  try { const ok = await invoke('group_leave', { id }); toast(ok ? 'Saliste del grupo' : 'Saliste. La propietaria está desconectada: te quita de la lista cuando vuelva.'); } catch (e) { fail(e); }
  refreshServer();
};
A['member-remove'] = async (el) => {
  if (!(await dialog({ title: 'Quitar del grupo', body: '<p>Pierde el acceso a este servidor. Para volver necesita una invitación nueva.</p>', confirm: 'Quitar' }))) return;
  try { await invoke('member_remove', { id: state.params.id, nodeId: el.dataset.node }); } catch (e) { fail(e); }
  drawTab();
};
A.handover = async () => {
  const g = state.share?.group; if (!g) return;
  const eligible = g.members.filter((m) => !m.isMe && m.online && m.canHost);
  let target = eligible[0]?.nodeId || null;
  const me = g.members.find((m) => m.isMe);
  const ok = await dialog({ title: 'Pasar el servidor a otra PC', body: `<p class="sm">Ahora lo aloja <b>${esc(me?.name || 'esta PC')}</b>. Qué pasa:</p>
    <ol class="sm t2" style="margin:4px 0 10px;padding-left:20px"><li>Se guarda el mundo y se apaga acá (los jugadores se desconectan unos segundos).</li><li>La otra PC copia solo lo que le falta y comprueba que tiene lo último.</li><li>Lo enciende y todos vuelven a entrar con la misma dirección.</li></ol>
    <p class="xs t3">Nunca queda encendido en dos PCs. Si algo falla, vuelve a encenderse acá con el mismo mundo. La administración no cambia.</p>
    <label class="field">PC de destino<select class="input" id="ho-target">${eligible.map((m) => `<option value="${esc(m.nodeId)}">${esc(m.name)} · estado ${esc(ago(m.latestAt))}${m.path ? ` · ${m.path === 'relay' ? 'por relay' : 'directa'}` : ''}</option>`).join('')}</select></label>`, confirm: 'Pasar ahora', onMount: (d) => d.querySelector('#ho-target').addEventListener('change', (e) => { target = e.target.value; }) });
  if (!ok) return;
  toast('Pasando el servidor…');
  try { const to = await invoke('group_handover', { id: state.params.id, target }); toast(`Servidor pasado a ${to}`); } catch (e) { fail(e); }
  refreshServer(); drawTab();
};
A.release = async () => {
  if (!(await dialog({ title: 'Guardar y soltar', body: '<p>Se apaga acá, se toma un punto final y se espera a que otra PC del grupo lo copie. Después cualquiera puede encenderlo con ese estado.</p>', confirm: 'Guardar y soltar' }))) return;
  try { const n = await invoke('group_release', { id: state.params.id }); toast(n > 0 ? `Soltado: ${n} PC tiene la última versión` : 'Soltado. Ninguna otra PC estaba conectada: la última versión quedó solo en esta PC', n > 0 ? 'ok' : 'error'); } catch (e) { fail(e); }
  refreshServer(); drawTab();
};
A['take-here'] = async () => {
  if (!(await dialog({ title: 'Recuperar el servidor en esta PC', body: '<p>Usalo solo si sabés que la PC anfitriona se apagó o se quedó sin internet. Se enciende acá con el último estado que copió esta PC: lo que se jugó después en la otra PC no está incluido. Si la otra PC vuelve, se detiene sola y aparta su copia (no se mezclan).</p>', confirm: 'Recuperar aquí' }))) return;
  toast('Recuperando…');
  try { await invoke('group_take_here', { id: state.params.id }); toast('El servidor está en línea en esta PC'); } catch (e) { fail(e); }
  refreshServer(); drawTab();
};
A['refresh-now'] = async (el) => {
  el.disabled = true; el.classList.add('spin');
  try { await invoke('group_refresh', { id: state.params.id }); await refreshServer(); if (state.tab === 'group') await drawTab(); toast('Actualizado'); } catch (e) { fail(e); }
  el.disabled = false; el.classList.remove('spin');
};
A['group-sync'] = async () => { try { await invoke('group_sync', { id: state.params.id }); toast('Sincronizado'); } catch (e) { fail(e); } drawTab(); };

/* ───────── Ajustes del servidor (copia de trabajo + barra de guardado) ───────── */
const srvEdit = { cfg: null, extra: '', extraOrig: '' };
const isDirty = () => srvEdit.cfg && (JSON.stringify(srvEdit.cfg) !== JSON.stringify(state.server.config) || srvEdit.extra !== srvEdit.extraOrig);
tabDraw.settings = async (el) => {
  const c = state.server.config;
  if (!srvEdit.cfg || srvEdit.cfg.id !== c.id) {
    srvEdit.cfg = clone(c);
    const extra = await invoke('server_properties_extra', { id: c.id }).catch(() => ({}));
    srvEdit.extra = srvEdit.extraOrig = Object.entries(extra).map(([k, v]) => `${k}=${v}`).join('\n');
  }
  const e = srvEdit.cfg;
  const opt = (map, cur) => Object.entries(map).map(([k, v]) => `<option value="${k}" ${String(k) === String(cur) ? 'selected' : ''}>${v}</option>`).join('');
  const hw = state.hw || (state.hw = await invoke('hardware_snapshot').catch(() => null));
  const maxMem = hw ? hw.assessment.maxServerRamMb : 16384;
  const sec = (id, title, body, badge = '') => `<section class="section" id="ss-${id}"><div class="spread"><h2>${title}</h2>${badge}</div><div class="card pad stack" style="gap:16px">${body}</div></section>`;
  el.innerHTML = `<div class="settings">
    <nav class="toc" aria-label="Secciones">${[['general', 'General'], ['perf', 'Memoria y Java'], ['world', 'Juego'], ['dist', 'Distancias'], ['net', 'Jugadores y red'], ['save', 'Copias'], ['expert', 'Avanzado'], ['danger', 'Zona de peligro']].map(([k, v]) => `<button data-a="ss-toc" data-v="${k}">${v}</button>`).join('')}</nav>
    <div class="stack" style="gap:24px">
      ${sec('general', 'General', `<div class="form">
        <label class="field">Nombre<input class="input" data-bind="name" maxlength="40" value="${esc(e.name)}"></label>
        <div class="field">Versión de Minecraft<div class="verrow"><span class="input ro">${loaderName(e.loader)} ${esc(e.mcVersion)}</span><button class="btn" data-a="ver-change" data-tone="cycle">${icon('sync', 15)}Cambiar versión</button></div><span class="hint">939 Host revisa qué implica el cambio para este servidor y te ofrece actualizarlo, hacer una copia o empezar de cero.</span></div>
        <div class="field">Logo<div class="verrow">${srvLogo(state.server.logoUrl, 40)}<span class="grow sm t2">${e.logo ? (e.logo === '939' ? 'Logo de 939 Host' : e.logo === 'custom' ? 'Imagen propia' : e.logo.startsWith('skin:') ? `Skin de ${esc(e.logo.slice(5))}` : 'Diseño de 939 Host') : 'Ícono genérico'}</span><button class="btn" data-a="logo-edit">${icon('image', 15)}Cambiar logo</button></div><span class="hint">Se ve en tus listas, en la Papelera y en la lista de servidores de Minecraft.</span></div>
        <label class="field full">Descripción<input class="input" data-bind="description" maxlength="120" value="${esc(e.description)}"></label>
        <label class="field full">Mensaje del servidor (MOTD)<input class="input" data-bind="motd" maxlength="120" value="${esc(e.motd)}"></label></div>`)}
      ${sec('perf', 'Memoria y Java', `<div class="field"><div class="range-head"><span>Memoria (RAM)</span><span class="mono" id="mem-label">${fmtMB(e.memoryMb)}</span></div>
          <input type="range" min="1024" max="${Math.max(maxMem, e.memoryMb)}" step="512" value="${e.memoryMb}" data-bind="memoryMb" data-type="int" data-label="mem-label">
          ${hw ? `<span class="hint">Recomendado para esta PC: ${fmtMB(hw.assessment.recommendedServerRamMb)} · máximo seguro ${fmtMB(maxMem)}.</span>` : ''}</div>
        <label class="field">Versión de Java<select class="input" data-bind="javaChoice" data-type="java">${[[null, `Automática — Java ${c.javaRequired === 16 ? 17 : (c.javaRequired || c.javaMajor || '?')} (recomendada)`], ...[8, 11, 17, 21, 25].filter((j) => j >= Math.max(8, c.javaRequired || 0) && j !== (c.javaRequired === 16 ? 17 : c.javaRequired)).map((j) => [j, `Java ${j}`])].map(([k, l]) => `<option value="${k ?? ''}" ${(e.javaChoice ?? null) === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <span class="hint">939 Host descarga cada Java desde Eclipse Temurin y lo verifica. Cada servidor puede usar uno distinto; solo se ofrecen versiones compatibles con Minecraft ${esc(c.mcVersion)}.${c.javaMajor ? ` Ahora usa Java ${c.javaMajor}.` : ''}</span></label>
        <label class="field">Perfil de Java<select class="input" data-bind="jvmProfile">${opt({ balanced: 'Equilibrado (G1) — recomendado', lowlatency: 'Baja latencia (ZGC) — para mucha memoria', custom: 'Personalizado — solo mis argumentos' }, e.jvmProfile)}</select></label>
        <label class="field">Argumentos extra de Java<input class="input mono" data-bind="extraJvmArgs" value="${esc(e.extraJvmArgs)}" placeholder="-Dejemplo=1"><span class="hint">Se agregan al final. Con el perfil Personalizado son los únicos (además de la memoria).</span></label>
        <div class="field">Línea de Java resultante<div class="addr"><span id="jvm-preview" class="xs">…</span></div></div>`, '<span class="chip">Se aplica al reiniciar</span>')}
      ${sec('world', 'Juego', `<div class="form">
        <label class="field">Dificultad<select class="input" data-bind="difficulty">${opt(DIFF, e.difficulty)}</select></label>
        <label class="field">Modo de juego<select class="input" data-bind="gamemode">${opt(MODE, e.gamemode)}</select></label>
        <label class="field">Tipo de mundo<select class="input" data-bind="levelType">${opt({ 'minecraft:normal': 'Normal', 'minecraft:flat': 'Plano', 'minecraft:large_biomes': 'Biomas grandes', 'minecraft:amplified': 'Amplificado' }, e.levelType)}</select><span class="hint">Solo afecta a mundos nuevos.</span></label>
        <label class="field">Semilla<input class="input mono" data-bind="levelSeed" value="${esc(e.levelSeed)}"><span class="hint">Solo afecta a mundos nuevos.</span></label>
        <label class="field">Protección del spawn (bloques)<input class="input mono" type="number" min="0" max="1000" data-bind="spawnProtection" data-type="int" value="${e.spawnProtection}"><span class="hint">${+e.spawnProtection ? `Activa: solo los operadores construyen a ${e.spawnProtection} bloques del spawn. 0 la apaga.` : 'Desactivada: todos pueden construir en el spawn. Poné un número para activarla.'}</span></label>
        <div></div>
        <label class="check"><input type="checkbox" data-bind="pvp" ${e.pvp ? 'checked' : ''}><span>Combate entre jugadores (PvP)</span></label>
        <label class="check"><input type="checkbox" data-bind="hardcore" ${e.hardcore ? 'checked' : ''}><span>Hardcore<span class="hint">Una sola vida.</span></span></label>
        <label class="check"><input type="checkbox" data-bind="allowFlight" ${e.allowFlight ? 'checked' : ''}><span>Permitir vuelo<span class="hint">Evita expulsiones falsas con mods de movimiento.</span></span></label>
        <label class="check"><input type="checkbox" data-bind="enableCommandBlock" ${e.enableCommandBlock ? 'checked' : ''}><span>Bloques de comandos</span></label></div>`)}
      ${sec('dist', 'Distancias', `<div class="form">
        <div class="field"><div class="range-head"><span>Visión</span><span class="mono" id="vd-label">${e.viewDistance} chunks</span></div><input type="range" min="2" max="32" value="${e.viewDistance}" data-bind="viewDistance" data-type="int" data-label="vd-label" data-suffix=" chunks"></div>
        <div class="field"><div class="range-head"><span>Simulación</span><span class="mono" id="sd-label">${e.simulationDistance} chunks</span></div><input type="range" min="2" max="32" value="${e.simulationDistance}" data-bind="simulationDistance" data-type="int" data-label="sd-label" data-suffix=" chunks"></div></div>
        <p class="sm t2" style="margin:0">Se ve lejos, pero solo se simula cerca: es lo que más ayuda con muchos mobs.</p>`)}
      ${sec('net', 'Jugadores y red', `<div class="form">
        <label class="field">Puerto<input class="input mono" type="number" min="1024" max="65535" data-bind="port" data-type="int" value="${e.port}"></label>
        <label class="field">Jugadores máximos<input class="input mono" type="number" min="1" max="500" data-bind="maxPlayers" data-type="int" value="${e.maxPlayers}"></label>
        <label class="check"><input type="checkbox" data-bind="onlineMode" ${e.onlineMode ? 'checked' : ''}><span>Verificar cuentas con Mojang<span class="hint">Recomendado.</span></span></label>
        <label class="check"><input type="checkbox" data-bind="whitelist" ${e.whitelist ? 'checked' : ''}><span>Lista blanca<span class="hint">Agregá jugadores desde la pestaña Jugadores.</span></span></label></div>`)}
      ${sec('save', 'Copias y sincronización', `<div class="form">
        <label class="field">Puntos de restauración<select class="input" data-bind="restoreIntervalMin" data-type="int">${[15, 30, 60, 120].map((m) => `<option value="${m}" ${m === e.restoreIntervalMin ? 'selected' : ''}>Cada ${m} minutos</option>`).join('')}</select><span class="hint">Momentos a los que se puede volver.</span></label>
        <label class="field">Sincronización entre PCs<select class="input" data-bind="syncIntervalMin" data-type="int">${[5, 10, 15, 30, 60].map((m) => `<option value="${m}" ${m === e.syncIntervalMin ? 'selected' : ''}>Cada ${m} minutos</option>`).join('')}</select><span class="hint">Lo máximo que se pierde si el anfitrión se apaga de golpe.</span></label></div>`)}
      ${sec('expert', 'Avanzado', `<label class="field">Otras claves de server.properties<textarea class="input" id="extra-props" spellcheck="false">${esc(srvEdit.extra)}</textarea><span class="hint">Una por línea: clave=valor. Las claves que manejan las secciones de arriba se ignoran acá.</span></label>
        <div class="spread"><div><b>Reinstalar archivos del servidor</b><div class="sm t2">Vuelve a descargar y verificar el servidor y Java. No toca el mundo.</div></div><button class="btn" data-a="reinstall">Reinstalar</button></div>`)}
      <section class="section" id="ss-danger"><h2>Zona de peligro</h2><div class="card list">
        <div class="li"><div class="grow"><b>Informe de diagnóstico</b><div class="sm t2">Un .zip con registros, errores, mods y configuración (sin el mundo ni claves) para pedir ayuda.</div></div><button class="btn s" data-a="diag">Generar informe</button></div>
        <div class="li"><div class="grow"><b>Borrar servidor</b><div class="sm t2">Se mueve a la Papelera de 939 Host; no se elimina del disco.</div></div><button class="btn s" data-a="delete" data-tone="danger">${icon('trash', 14)}Borrar…</button></div></div></section>
      <div class="savebar" id="savebar"></div>
    </div></div>`;
  updateSavebar();
  updateJvmPreview();
  onLeave(() => { srvEdit.cfg = null; });
  scrollSpy('.settings .toc', 'ss');
  guards.push(async () => !isDirty() || (await dialog({ title: 'Hay cambios sin guardar', body: '<p>Si salís de Ajustes se descartan.</p>', confirm: 'Descartar cambios' }) && (srvEdit.cfg = null, true)));
};
function updateSavebar() {
  const bar = $('#savebar');
  if (!bar) return;
  const d = isDirty();
  bar.classList.toggle('dirty', d);
  bar.innerHTML = d ? `<b>Cambios sin guardar</b><div class="btns"><button class="btn" data-a="ss-discard">Descartar</button><button class="btn pri" data-a="ss-save">Guardar cambios</button></div>`
    : `<span class="sm t3">${icon('check', 14)}</span><span class="sm t3 grow">Todo guardado.</span>`;
}
const updateJvmPreview = debounce(async () => {
  const el = $('#jvm-preview');
  if (!el || !srvEdit.cfg) return;
  try { el.textContent = `java ${await invoke('jvm_preview', { config: srvEdit.cfg })} -jar … nogui`; } catch { /* nada */ }
}, 150);
A['ss-toc'] = (el) => { el.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === el)); document.getElementById(`ss-${el.dataset.v}`)?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }); };
A['ss-discard'] = () => { srvEdit.cfg = null; drawTab(); };
A['ss-save'] = async () => {
  const e = clone(srvEdit.cfg);
  const extra = {};
  for (const line of srvEdit.extra.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i <= 0) { toast(`Línea inválida en server.properties: «${t}»`, 'error'); return; }
    extra[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  e.extraProperties = extra;
  try {
    const saved = await invoke('update_server', { config: e });
    state.server.config = saved; srvEdit.cfg = clone(saved); srvEdit.extraOrig = srvEdit.extra;
    toast(isActive(state.server) ? 'Guardado. Se aplica al reiniciar el servidor.' : 'Cambios guardados');
    state.server = await invoke('get_server', { id: saved.id });
    drawHeader(); updateSavebar();
  } catch (err) { fail(err); }
};
main.addEventListener('input', (ev) => {
  const el = ev.target;
  if (el.id === 'extra-props') { srvEdit.extra = el.value; updateSavebar(); return; }
  if (!el.dataset.bind || !srvEdit.cfg) return;
  const val = el.type === 'checkbox' ? el.checked : el.dataset.type === 'int' ? parseInt(el.value, 10) || 0 : el.dataset.type === 'java' ? (el.value ? parseInt(el.value, 10) : null) : el.value;
  srvEdit.cfg[el.dataset.bind] = val;
  if (el.dataset.label) document.getElementById(el.dataset.label).textContent = el.dataset.bind === 'memoryMb' ? fmtMB(val) : `${val}${el.dataset.suffix || ''}`;
  updateSavebar(); updateJvmPreview();
});
A.diag = async (el) => {
  el.disabled = true;
  try { await invoke('diagnostics_report', { id: state.params.id }); toast('Informe guardado en la carpeta de registros'); await invoke('open_folder', { id: null, which: 'applogs' }); } catch (e) { fail(e); }
  el.disabled = false;
};
A.delete = async () => {
  const name = state.server.config.name;
  if (isActive(state.server)) { toast('Detené el servidor antes de borrarlo.', 'error'); return; }
  if (!(await dialog({ title: `Borrar «${name}»`, danger: true, body: '<p>El servidor, su mundo, sus mods y sus copias van a la <b>Papelera</b>. Se conservan 30 días y podés restaurarlos completos desde <b>Papelera</b> en la barra lateral.</p>', confirm: 'Mover a la Papelera', requireText: name }))) return;
  try { await invoke('delete_server', { id: state.params.id, confirmName: name }); toast('Movido a la Papelera · se conserva 30 días'); srvEdit.cfg = null; guards.length = 0; refreshTrashCount(); go('servers'); } catch (e) { fail(e); }
};

A['remote-stop'] = async (el) => {
  const id = el.dataset.id;
  if (!(await dialog({ title: 'Detener el servidor', body: '<p>Lo apaga la PC que lo aloja: guarda el mundo y los jugadores conectados se desconectan.</p>', confirm: 'Detener' }))) return;
  el.disabled = true;
  try { toast(await invoke('group_stop_remote', { id })); } catch (e) { fail(e); el.disabled = false; }
};

/* Estado del servidor en la PC que lo aloja: el mismo para todas las PCs del grupo. */
/* Qué PC conviene que aloje el servidor: red medida entre las PCs del grupo (pesa más), equipo
   y subida. Es una recomendación: la elección sigue siendo manual. */
function rankingCard(g) {
  const r = g.ranking || [];
  if (r.length < 2) return '';
  return `<div class="card pad stack"><div class="spread"><h2>Mejor PC para alojar</h2><span class="xs t3">Red 55 % · equipo 30 % · subida 15 %</span></div>
    <div class="list">${r.map((x) => `<div class="li" style="align-items:flex-start"><div class="grow stack" style="gap:2px">
      <div class="row" style="gap:8px"><b>${esc(x.name)}</b>${x.recommended ? '<span class="chip s fill">Recomendada</span>' : ''}${x.blocked ? `<span class="chip s">${esc(x.blocked)}</span>` : ''}<span class="mono sm t2" style="margin-left:auto">${x.score}/100</span></div>
      ${x.reasons.map((t) => `<span class="xs t3">${esc(t)}</span>`).join('')}</div></div>`).join('')}</div>
    <p class="xs t3" style="margin:0">Medido en vivo entre las PCs del grupo (latencia, variación y pérdida de las consultas de los últimos minutos; subida al copiar el mundo). Para cambiar de anfitriona usá «Solicitar ser anfitrión» o «Pasar a…».</p></div>`;
}

const REMOTE_STATE = { stopped: 'Apagado', starting: 'Iniciando', preparing: 'Preparando', ready: 'Listo', running: 'En ejecución', saving: 'Guardando',
  restarting: 'Reiniciando', transferring: 'Transfiriendo anfitrión', recovering: 'Recuperándose', error: 'Error', unreachable: 'Sin respuesta', unknown: 'En otra PC' };
function remoteStatePill(g) {
  const h = g.hostState || { state: 'unknown' };
  const label = REMOTE_STATE[h.state] || 'En otra PC';
  const extra = h.state === 'running' && h.players ? ` · ${h.players} ${h.players === 1 ? 'jugador' : 'jugadores'}` : '';
  const shape = ['ready', 'running'].includes(h.state) ? SHAPES.dot : ['starting', 'preparing', 'saving', 'restarting', 'transferring', 'recovering'].includes(h.state) ? SHAPES.ring : SHAPES.dot;
  return `<span class="statepill" title="${esc(h.detail || '')}">${shape}${label}${extra}</span>`;
}
A['member-op'] = async (el) => {
  const id = state.params.id;
  if (el.dataset.op) {
    if (!(await dialog({ title: `Quitar el OP de ${el.dataset.name}`, body: `<p>La cuenta <b>${esc(el.dataset.op)}</b> deja de ser OP en este servidor de Minecraft. Lo aplica la PC que lo aloja cuando el servidor está encendido. No cambia sus permisos en 939 Host.</p>`, confirm: 'Quitar OP' }))) return;
    try { await invoke('group_mc_op', { id, node: el.dataset.node, mcName: null }); toast('OP quitado'); } catch (e) { fail(e); }
  } else {
    let typed = '';
    const r = await dialog({ title: `Dar OP en Minecraft a ${el.dataset.name}`,
      body: `<p>OP permite usar comandos de administración dentro del juego (por ejemplo, cambiar la hora o expulsar jugadores). Es distinto de los permisos de 939 Host: ser coanfitriona no da OP y dar OP no da permisos de 939 Host.</p>
        <label class="field">Nombre de su cuenta de Minecraft<input class="input" id="op-name" maxlength="16" autocomplete="off" spellcheck="false" placeholder="por ejemplo, Archimak"></label>
        <p class="sm t2">Queda firmado por esta PC (propietaria): nadie más puede darlo ni dárselo a sí misma. Lo podés quitar cuando quieras.</p>`,
      confirm: 'Dar OP', onMount: (d) => { const i = d.querySelector('#op-name'); i.focus(); i.addEventListener('input', () => { typed = i.value; }); } });
    if (!r) return;
    const name = typed.trim();
    if (!name) { toast('Escribí el nombre de su cuenta de Minecraft.', 'error'); return; }
    try { await invoke('group_mc_op', { id, node: el.dataset.node, mcName: name }); toast(`OP para ${name}`); } catch (e) { fail(e); }
  }
  drawTab();
};

/* ── Jugadores sin 939 Host: interruptor de la propietaria, entradas desde Internet y dirección ── */
const PUBLIC = {};
const EXT = {};
function loadExt(id, force = false) {
  const e = EXT[id];
  if (!force && e && (e.loading || Date.now() - e.at < 8000)) return;
  EXT[id] = { ...(e || {}), loading: true, at: Date.now() };
  invoke('external_status', { id }).then((v) => { EXT[id] = { v, at: Date.now() }; if (state.route === 'server' && state.params.id === id && state.tab === 'summary') drawTab(); })
    .catch(() => { EXT[id] = { v: null, at: Date.now() }; });
}
const ENT_STATE = { preparando: 'Preparando', abierta: 'Abierta, sin comprobar', comprobada: 'Funciona', 'sin-acceso': 'No se llega desde Internet', cgnat: 'IP compartida por el proveedor (CGNAT)', error: 'Error' };
/* Dirección en la red de la casa: la IP real de esta PC (no «IP + puerto» genérico). Solo se
   muestra como válida si el servidor acepta conexiones de la red local. */
function lanRow(c) {
  const x = EXT[c.id]?.v;
  const cp = (t) => `<button class="btn s icon ghost" data-a="copy" data-text="${esc(t)}" data-msg="Dirección copiada" aria-label="Copiar">${icon('copy', 14)}</button>`;
  if (!x) return `<div class="kv"><span class="k">En tu red local</span><span class="sm t3">Buscando la IP de esta PC…</span></div>`;
  if (!x.lanIp) return `<div class="kv"><span class="k">En tu red local</span><span class="sm t2">No se pudo saber la IP de esta PC (¿sin conexión de red?)</span></div>`;
  const a = `${x.lanIp}:${x.gamePort}`;
  if (!x.lanAccess) return `<div class="kv"><span class="k">En tu red local</span><span class="sm t2">Apagado: activá «Permitir conexiones de mi red local» en Ajustes para usar <span class="mono">${esc(a)}</span></span></div>`;
  return `<div class="kv"><span class="k">En tu red local</span><span class="row" style="gap:6px"><span class="mono">${esc(a)}</span>${cp(a)}</span></div>`;
}
/* Todas las direcciones que funcionan, listas para pegar en un chat. Solo entran las
   comprobadas o las que no dependen de Internet. */
function connLines(c) {
  const x = EXT[c.id]?.v, ai = state.aliases?.items.find((i) => i.id === c.id), al = ai && ai.inHosts && ai.listening ? ai.address : null;
  const L = [`Minecraft ${c.mcVersion}${c.loader === 'vanilla' ? '' : ` con ${loaderName(c.loader)}`}`];
  if (al) L.push(`Con 939 Host: ${al}`);
  if (x?.allowed === true && (x.publicName || (x.best && x.bestVerified))) L.push(`Desde Internet: ${x.publicName || x.best}`);
  if (x?.lanIp && x.lanAccess) L.push(`En la misma red: ${x.lanIp}:${x.gamePort}`);
  L.push(`En esta PC: localhost:${c.port}`);
  return L;
}
function copyAllBtn(c) {
  return `<button class="btn s ghost" style="align-self:flex-start" data-a="copy" data-text="${esc(connLines(c).join('\n'))}" data-msg="Direcciones copiadas">${icon('copy', 14)}Copiar todas las direcciones</button>`;
}
/* Direcciones: cuatro datos simples, cada uno con su ícono, su valor y copiar. Lo que no está
   disponible dice por qué en pocas palabras. Nada figura como accesible desde Internet sin haberlo
   comprobado desde otra PC. */
function addrList(c) {
  loadExt(c.id);
  const x = EXT[c.id]?.v;
  const al = state.aliases?.items.find((i) => i.id === c.id && i.inHosts && i.listening)?.address;
  const cp = (t, what) => `<button class="btn s icon ghost" data-a="copy" data-text="${esc(t)}" data-msg="${what} copiada" aria-label="Copiar">${icon('copy', 14)}</button>`;
  const row = (ic, label, value, why, copyMsg = 'Dirección') => `<div class="addr-row"><span class="addr-ic">${icon(ic, 16)}</span><div class="grow" style="min-width:0"><div class="xs t3">${label}</div>${value ? `<div class="mono addr-v">${esc(value)}</div>` : `<div class="sm t2">${why}</div>`}</div>${value ? cp(value, copyMsg) : ''}</div>`;
  const lan = !x ? null : x.lanIp && x.lanAccess ? `${x.lanIp}:${x.gamePort}` : null;
  const lanWhy = !x ? 'Buscando…' : !x.lanIp ? 'No se pudo saber (¿sin red?).' : `Apagado: activá «Permitir conexiones de mi red local» en Ajustes.`;
  const pubAddr = x && x.allowed === true && x.bestVerified ? (x.publicName || x.best) : null;
  const pubIp = pubAddr ? pubAddr.replace(/:\d+$/, '').replace(/^\[|\]$/g, '') : null;
  const pubWhy = !x ? 'Buscando…' : x.allowed === false ? 'Cerrado: solo se entra con 939 Host.' : x.allowed !== true ? 'Sin abrir: los amigos entran con 939 Host.' : (x.entrances?.length ? 'Todavía no se comprobó desde Internet (puede ser CGNAT o el router).' : 'Ninguna PC es entrada todavía.');
  const friends = al || (state.share?.enabled && state.share.routePort ? `127.0.0.1:${state.share.routePort}` : null);
  return `<div class="addr-list">
    ${row('pc', 'IP de tu red local', lan, lanWhy, 'IP')}
    ${row('globe', 'IP pública', pubIp, pubWhy, 'IP')}
    ${row('friends', 'Dirección para tus amigos', friends, 'Compartí el servidor e invitá a tus amigos.')}${pubAddr && friends ? `<div class="xs t3" style="margin:-4px 0 4px 38px">Amigos sin 939 Host: <span class="mono">${esc(pubAddr)}</span> ${cp(pubAddr, 'Dirección')}</div>` : ''}
    ${row('key', 'Puerto del servidor', String(c.port), '', 'Puerto')}
    <div class="row" style="gap:8px;margin-top:6px">${copyAllBtn(c)}<button class="btn s ghost" data-a="ext-open" data-id="${esc(c.id)}">${icon('settings', 14)}Jugadores sin 939 Host</button></div></div>`;
}
function publicRow(id) {
  loadExt(id);
  const x = EXT[id]?.v;
  if (!x && EXT[id] && !EXT[id].loading) return '';
  if (!x) return `<div class="kv"><span class="k">Desde Internet</span><span class="sm t3">Cargando…</span></div>`;
  let val;
  if (x.allowed === false) val = '<span class="sm t2">Bloqueado: solo se entra con 939 Host</span>';
  else if (x.allowed !== true) val = `<span class="sm t2">${x.lanAccess ? 'Solo desde tu red local' : 'Solo con 939 Host'}</span>`;
  else {
    const addr = x.publicName || x.best;
    val = addr ? `<span class="mono">${esc(addr)}</span><button class="btn s icon ghost" data-a="copy" data-text="${esc(addr)}" data-msg="Dirección copiada" aria-label="Copiar dirección">${icon('copy', 14)}</button>${x.publicName ? '' : `<span class="xs t3">${x.bestVerified ? 'comprobada' : 'sin comprobar'}</span>`}`
      : '<span class="sm t2">Permitido, pero sin entrada desde Internet todavía</span>';
  }
  return `<div class="kv"><span class="k">Desde Internet</span><span class="row wrap" style="gap:6px;justify-content:flex-end">${val}<button class="btn s ghost" data-a="ext-open" data-id="${esc(id)}">Configurar</button></span></div>`;
}
function entranceRows(x) {
  if (!x.entrances.length) return `<div class="li"><div class="grow sm t2">Ninguna PC del grupo es entrada todavía. ${x.consent ? 'Esta PC acepta serlo: se abre cuando el permiso esté activado.' : 'Activá «Recibir jugadores de Internet en esta PC» abajo o en la PC que prefieras.'}</div></div>`;
  return x.entrances.map((e) => `<div class="li"><div class="grow stack" style="gap:2px">
      <div class="row wrap" style="gap:8px"><b>${esc(e.isMe ? 'Esta PC' : e.name)}</b><span class="chip s ${e.info.state === 'comprobada' ? 'fill' : ''}">${esc(ENT_STATE[e.info.state] || e.info.state)}</span>${e.online ? '' : '<span class="chip s">Desconectada</span>'}</div>
      ${e.info.addr ? `<span class="mono sm">${esc(e.info.addr)}</span>` : ''}
      <span class="sm t2">${esc(e.info.detail || '')}</span>
      ${e.isMe && e.info.addrV6 ? `<span class="xs t3">También por IPv6: <span class="mono">${esc(e.info.addrV6)}</span> (depende del firewall de tu router)</span>` : ''}
      ${e.isMe && e.info.voice ? `<span class="xs t3">${esc(e.info.voice)}</span>` : ''}
      ${e.isMe && e.info.local && e.info.state === 'sin-acceso' ? `<span class="xs t3">Para abrirlo a mano: reenviá el puerto TCP ${esc(e.info.local.split(':').pop())} hacia <span class="mono">${esc(e.info.local.split(':')[0])}</span> en tu router.</span>` : ''}
    </div>${e.info.addr ? `<button class="btn s icon ghost" data-a="copy" data-text="${esc(e.info.addr)}" data-msg="Dirección copiada" aria-label="Copiar">${icon('copy', 14)}</button>` : ''}</div>`).join('');
}
A['ext-open'] = async (el) => {
  const id = el.dataset.id;
  let x;
  try { x = await invoke('external_status', { id }); } catch (e) { fail(e); return; }
  const allowed = x.allowed === true;
  let name = x.publicName || '', port = x.myPort, wantAllow = allowed, wantConsent = x.consent;
  const r = await dialog({ title: 'Jugadores sin 939 Host', wide: true,
    body: `<div class="stack" style="gap:14px">
      <div class="card" style="padding:0 20px"><label class="switch" ${x.canChange ? '' : 'style="cursor:default"'}><div class="grow"><b>Permitir conexiones sin 939 Host</b>
        <span class="sm t2">Encendido: cualquiera con la dirección puede <b>jugar</b> con su Minecraft normal, sin instalar nada ni tener cuenta de 939 Host. No puede alojar el servidor, administrarlo desde 939 Host ni tomar el control. Apagado: solo entran quienes tienen 939 Host; el grupo y el alojamiento siguen igual.</span>
        ${x.canChange ? '' : '<span class="sm t3">Lo decide la PC propietaria.</span>'}</div>
        <input type="checkbox" id="ext-allow" ${allowed ? 'checked' : ''} ${x.canChange ? '' : 'disabled'} aria-label="Permitir conexiones sin 939 Host"></label></div>
      ${!x.onlineMode ? `<div class="note">${icon('alert')}<div class="grow"><b>Necesita «Verificar cuentas con Mojang»</b><span class="sm t2">Sin el modo online, cualquiera podría entrar con el nombre de un operador. Activalo en Ajustes → Jugadores y red.</span></div></div>` : ''}
      ${x.onlineMode && !x.whitelist && allowed ? `<div class="note">${icon('info')}<div class="grow"><span class="sm t2">Recomendado: activá la lista blanca para que solo entren las cuentas que agregues, aunque la dirección circule.</span></div></div>` : ''}
      <div class="stack" style="gap:8px"><div class="sec">Entradas desde Internet</div>
        <div class="list card">${entranceRows(x)}</div>
        <span class="xs t3">Una entrada es una PC del grupo que recibe a esos jugadores y los lleva a la PC que aloja en ese momento: la dirección no cambia cuando cambia la anfitriona. Cada entrada la prueba otra PC del grupo desde su conexión. Si tu proveedor usa CGNAT o el router no abre puertos, desde Internet no se llega a esa PC: otra PC del grupo puede ser la entrada.</span></div>
      <div class="card" style="padding:0 20px">
        <label class="switch"><div class="grow"><b>Recibir jugadores de Internet en esta PC</b><span class="sm t2">Quien entre por acá ve la IP pública de esta PC. Solo se reenvía al juego. Vale para todos los servidores que lo permitan.</span></div><input type="checkbox" id="ext-consent" ${x.consent ? 'checked' : ''} aria-label="Recibir jugadores de Internet en esta PC"></label>
        <div class="switch" style="cursor:default"><div class="grow"><b>Puerto público en esta PC</b><span class="sm t2">Con 25565 los jugadores no escriben puerto. Otro número se agrega a la dirección (por ejemplo, <span class="mono">…:25566</span>).</span></div><input class="input mono" type="number" id="ext-port" min="1024" max="65535" value="${port}" style="width:110px" aria-label="Puerto público"></div>
      </div>
      <label class="field">Nombre propio (opcional)<input class="input mono" id="pub-in" value="${esc(name)}" maxlength="200" spellcheck="false" placeholder="por ejemplo, mc.midominio.com"><span class="hint">Si tenés un dominio o un DNS dinámico que apunte a la entrada (o un servicio de túnel propio), se muestra en lugar de la IP. 939 Host no lo crea ni comprueba que apunte bien.</span></label>
    </div>`,
    buttons: [{ label: 'Guardar', value: 'save', kind: 'pri' }],
    onMount: (d) => {
      d.querySelector('#pub-in').addEventListener('input', (e) => { name = e.target.value; });
      d.querySelector('#ext-port').addEventListener('input', (e) => { port = Number(e.target.value); });
      d.querySelector('#ext-allow').addEventListener('change', (e) => { wantAllow = e.target.checked; });
      d.querySelector('#ext-consent').addEventListener('change', (e) => { wantConsent = e.target.checked; });
    } });
  if (r !== 'save') return;
  try {
    if (x.canChange && wantAllow !== allowed) await invoke('external_set', { id, allow: wantAllow });
    if (wantConsent !== x.consent) { await invoke('entrance_consent', { consent: wantConsent, mapping: null }); state.info.settings.publicEntrance = wantConsent; }
    if (port !== x.myPort) await invoke('entrance_port_set', { id, port });
    if ((name || '') !== (x.publicName || '')) await invoke('public_address_set', { id, address: name.trim() || null });
    toast('Guardado');
  } catch (e) { fail(e); }
  loadExt(id, true);
  drawTab();
};

A['copy-protect'] = async (el) => {
  try { await invoke('storage_protect', { id: state.params.id, key: el.dataset.key, on: el.dataset.on === '1' }); toast(el.dataset.on === '1' ? 'Protegida: no se borra sola' : 'Protección quitada'); } catch (e) { fail(e); }
  drawTab();
};
A['copy-verify'] = async (el) => {
  el.disabled = true; el.textContent = 'Verificando…';
  try { toast(await invoke('storage_verify', { id: state.params.id, key: el.dataset.key })); } catch (e) { fail(e); }
  el.disabled = false; el.textContent = 'Verificar';
};
