'use strict';
'require view';
'require fs';
'require uci';
'require poll';
'require rpc';
'require request';
'require ui';
'require view/amneziawg/base as base';

/*
 * Overview: server status, service control, core operations, plus a compact
 * summary of stored client configs and network tunnels.
 */

var callCoreUpdate = rpc.declare({
	object: 'luci.amneziawg_tools',
	method: 'getCoreUpdate',
	expect: { '': {} },
	reject: true
});

var callStartCoreUpdate = rpc.declare({
	object: 'luci.amneziawg_tools',
	method: 'startCoreUpdate',
	params: [ 'force' ],
	expect: { '': {} },
	reject: true
});

var callPrepareCoreUpload = rpc.declare({
	object: 'luci.amneziawg_tools',
	method: 'prepareCoreUpload',
	expect: { '': {} },
	reject: true
});

var callStartCoreUpload = rpc.declare({
	object: 'luci.amneziawg_tools',
	method: 'startCoreUpload',
	params: [ 'token', 'sha256' ],
	expect: { '': {} },
	reject: true
});

var callCancelCoreUpload = rpc.declare({
	object: 'luci.amneziawg_tools',
	method: 'cancelCoreUpload',
	params: [ 'token' ],
	reject: true
});

function statusRow(label, value) {
	return E('div', { 'class': 'awg-status-row' }, [
		E('span', { 'class': 'awg-status-label' }, label),
		E('div', { 'class': 'awg-status-value' }, [ value ])
	]);
}

return view.extend({
	load: function() {
		uci.unload([ 'network', 'firewall' ]);
		return Promise.all([
			base.manage([ 'status' ]),
			base.loadConfigs(),
			L.resolveDefault(uci.load('network'), null),
			base.readStatus()
		]);
	},

	render: function(data) {
		var self = this;
		var stateBadge = E('span', { 'class': 'awg-badge awg-badge--neutral' }, _('Collecting data...'));
		var toolsBadge = E('span', { 'class': 'awg-badge awg-badge--neutral' }, _('Collecting data...'));
		var addrValue = E('code', { 'class': 'awg-code' }, '—');
		var portValue = E('span', {}, '—');
		var mtuValue = E('span', {}, '—');
		var pubValue = E('code', { 'class': 'awg-code awg-break' }, '—');
		var obfsValue = E('code', { 'class': 'awg-code awg-break' }, '—');
		var devicesValue = E('span', {}, '—');
		var tunnelsValue = E('span', {}, '—');
		var configsValue = E('span', {}, '—');

		var summary = E('summary', { 'class': 'awg-status-summary' }, [
			E('span', { 'class': 'awg-status-caption' }, _('Server status')),
			E('span', { 'class': 'awg-status-actions' }, stateBadge),
			E('span', { 'class': 'awg-status-chevron', 'aria-hidden': 'true' }, '')
		]);

		var rows = E('div', { 'class': 'awg-status-rows' }, [
			statusRow(_('Service status'), stateBadge),
			statusRow(_('Core version'), toolsBadge),
			statusRow(_('Address'), addrValue),
			statusRow(_('Listen port'), portValue),
			statusRow(_('MTU'), mtuValue),
			statusRow(_('Server public key'), pubValue),
			statusRow(_('Obfuscation'), obfsValue),
			statusRow(_('Devices'), devicesValue),
			statusRow(_('Client tunnels'), tunnelsValue),
			statusRow(_('Stored configs'), configsValue)
		]);

		var details = E('details', { 'class': 'awg-status-details', 'open': 'open' }, [ summary, rows ]);
		var statusCard = E('div', { 'class': 'cbi-section awg-status-card' }, [ details ]);

		var narrow = window.matchMedia ? window.matchMedia('(max-width: 600px)') : null;
		function syncCollapsed() {
			if (!narrow)
				return;
			if (narrow.matches)
				details.removeAttribute('open');
			else
				details.setAttribute('open', 'open');
		}
		syncCollapsed();
		if (narrow && narrow.addEventListener)
			narrow.addEventListener('change', syncCollapsed);

		function updateServer(stText) {
			var st = base.kv(stText);
			var up = st.state === 'up';
			stateBadge.textContent = up ? _('Running') : _('Stopped');
			stateBadge.className = 'awg-badge ' + (up ? 'awg-badge--ok' : 'awg-badge--bad');
			if (st.tools === '1') {
				toolsBadge.textContent = st.tools_version || _('Installed');
				toolsBadge.title = st.tools_version && st.tools_version !== 'unknown' ? 'amneziawg-tools ' + st.tools_version : '';
				toolsBadge.className = 'awg-badge awg-badge--ok';
			} else {
				toolsBadge.textContent = _('Not installed');
				toolsBadge.title = '';
				toolsBadge.className = 'awg-badge awg-badge--warn';
			}
			addrValue.textContent = st.addr || '—';
			portValue.textContent = (st.port || '—') + ' / UDP';
			mtuValue.textContent = st.mtu || '—';
			pubValue.textContent = st.pubkey || '—';
			obfsValue.textContent = st.jc != null
				? ('Jc=' + (st.jc || '-') + ' Jmin=' + (st.jmin || '-') + ' Jmax=' + (st.jmax || '-') +
					' S1=' + (st.s1 || '-') + ' S2=' + (st.s2 || '-') +
					' H1=' + (st.h1 || '-') + ' H2=' + (st.h2 || '-') +
					' H3=' + (st.h3 || '-') + ' H4=' + (st.h4 || '-'))
				: '—';
			devicesValue.textContent = st.peers != null ? String(st.peers) : '—';
		}

		function updateTunnels(tunnels) {
			var st = base.readStatus();
			return st.then(function(status) {
				var upCount = tunnels.filter(function(t) { return status[t['.name']] && status[t['.name']].up; }).length;
				tunnelsValue.textContent = '%d / %d %s'.format(upCount, tunnels.length, _('up'));
			});
		}

		var serverText = data[0];
		var configs = data[1] || [];
		updateServer(serverText);
		configsValue.textContent = String(configs.length);
		var tunnels = base.getTunnels();
		updateTunnels(tunnels);

		function refresh() {
			return Promise.all([
				base.manage([ 'status' ]),
				base.loadConfigs(),
				L.resolveDefault(uci.load('network'), null)
			]).then(function(r) {
				updateServer(r[0]);
				configsValue.textContent = String((r[1] || []).length);
				tunnels = base.getTunnels();
				return updateTunnels(tunnels).then(function() { return r[0]; });
			}).catch(function() { return ''; });
		}

		var serviceBusy = false;
		var startBtn, stopBtn, restartBtn;

		function setServiceBusy(busy) {
			serviceBusy = busy;
			[ startBtn, stopBtn, restartBtn ].forEach(function(btn) {
				if (btn)
					btn.disabled = busy;
			});
		}

		function serviceAction(cmd, label) {
			return function() {
				if (serviceBusy)
					return Promise.resolve();
				setServiceBusy(true);
				return base.manage([ cmd ]).then(function(out) {
					var res = base.parseResult(out);
					if (!res.ok) {
						base.notify(res.message || base.fromError(res.code), 'danger');
						return refresh();
					}
					return refresh().then(function(stText) {
						if (!stText) {
							base.notify(_('The service status could not be verified.'), 'danger');
							return;
						}
						var st = base.kv(stText);
						var up = st.state === 'up';
						var wantUp = cmd !== 'stop';
						if (up === wantUp)
							base.notify(label, 'info');
						else if (wantUp)
							base.notify(_('The service failed to start. Check the system log.'), 'danger');
						else
							base.notify(_('The service still appears to be running.'), 'danger');
					});
				}).then(function() { setServiceBusy(false); },
					function() { setServiceBusy(false); });
			};
		}

		startBtn = E('button', {
			'class': 'btn cbi-button cbi-button-positive', 'type': 'button',
			'click': serviceAction('start', _('Service started.'))
		}, _('Start service'));
		stopBtn = E('button', {
			'class': 'btn cbi-button cbi-button-neutral', 'type': 'button',
			'click': serviceAction('stop', _('Service stopped.'))
		}, _('Stop service'));
		restartBtn = E('button', {
			'class': 'btn cbi-button cbi-button-apply', 'type': 'button',
			'click': serviceAction('restart', _('Service restarted.'))
		}, _('Restart service'));

		/* ---------------- Core operations (amneziawg-tools) ---------------- */

		var updateButton = E('button', {
			'class': 'btn cbi-button cbi-button-apply', 'type': 'button'
		}, _('Update core'));
		var forceButton = E('button', {
			'class': 'btn cbi-button', 'type': 'button'
		}, _('Force update'));
		var uploadButton = E('button', {
			'class': 'btn cbi-button', 'type': 'button'
		}, _('Upload core'));
		var updateMessage = E('span', { 'class': 'awg-update-message' }, '');
		var fileInput = E('input', { 'class': 'cbi-input-file', 'type': 'file', 'aria-label': _('Core file') });
		var fileError = E('p', { 'class': 'awg-field-error', 'role': 'alert' });
		var digestInput = E('input', {
			'class': 'cbi-input-text', 'id': 'awg-upload-sha256', 'type': 'text',
			'autocomplete': 'off', 'autocapitalize': 'none', 'spellcheck': 'false',
			'aria-describedby': 'awg-upload-sha256-error'
		});
		var digestError = E('p', { 'id': 'awg-upload-sha256-error', 'class': 'awg-field-error', 'role': 'alert' });
		var installButton = E('button', {
			'class': 'btn cbi-button cbi-button-apply', 'type': 'button'
		}, _('Upload and install'));
		var reverseLog = E('input', { 'type': 'checkbox' });
		var updateLog = E('textarea', {
			'class': 'cbi-input-textarea awg-update-log', 'rows': 8, 'readonly': 'readonly',
			'aria-label': _('Core update log'), 'style': 'display:none;'
		});
		var logOptions = E('label', { 'class': 'awg-update-options', 'style': 'display:none;' }, [
			reverseLog, E('span', {}, _('reverse'))
		]);
		var lastLog = '';
		var starting = false;
		var startError = '';
		var statusRequest = 0;
		var activeUpdate = false;
		var updateFinishedHere = false;
		var messages = {
			current: _('Already up to date'),
			finished: _('Updated'),
			failure: _('Update failed')
		};

		function selectedDigest() {
			var value = digestInput.value.trim();
			if (!value)
				return '';
			var match = /^(?:sha256:)?([0-9a-f]{64})$/i.exec(value);
			return match ? match[1].toLowerCase() : null;
		}

		function updateSelection() {
			var file = fileInput.files[0];
			var invalid = file && (file.size === 0 || file.size > 32 * 1024 * 1024);
			var invalidDigest = selectedDigest() === null;
			fileError.hidden = !invalid;
			fileError.textContent = invalid ? _('Choose a non-empty file of up to 32 MiB.') : '';
			digestError.hidden = !invalidDigest;
			digestError.textContent = invalidDigest ? _('Enter 64 hexadecimal characters with or without the sha256: prefix.') : '';
			digestInput.setAttribute('aria-invalid', String(invalidDigest));
			installButton.disabled = uploadButton.disabled || !file || invalid || invalidDigest;
		}

		function setBusy(busy) {
			updateButton.disabled = forceButton.disabled = uploadButton.disabled = !!busy;
			updateSelection();
		}
		setBusy(false);

		function showLog() {
			updateLog.value = reverseLog.checked ? lastLog.split('\n').reverse().join('\n') : lastLog;
		}
		reverseLog.addEventListener('change', showLog);

		function showUpdateStatus(result) {
			var state = result.state || 'idle';
			if (state === 'running') {
				startError = '';
				activeUpdate = true;
			} else if (activeUpdate && state !== 'idle') {
				activeUpdate = false;
				updateFinishedHere = true;
				refresh();
			}

			setBusy(state === 'running');
			if (state === 'running' || updateFinishedHere) {
				updateMessage.textContent = messages[state] || '';
				lastLog = result.log || '';
				logOptions.style.display = lastLog ? 'inline-flex' : 'none';
				updateLog.style.display = lastLog ? 'block' : 'none';
				showLog();
			} else {
				updateMessage.textContent = startError;
				lastLog = '';
				logOptions.style.display = updateLog.style.display = 'none';
			}
		}

		function refreshUpdate() {
			if (starting)
				return;
			var request = ++statusRequest;
			return callCoreUpdate().then(function(result) {
				if (request === statusRequest)
					showUpdateStatus(result);
			}).catch(function() {
				if (request === statusRequest)
					updateMessage.textContent = _('Update status unavailable');
			});
		}

		function runUpdate(start, message, failure) {
			if (updateButton.disabled)
				return;
			starting = true;
			startError = '';
			statusRequest++;
			activeUpdate = true;
			updateFinishedHere = false;
			setBusy(true);
			updateMessage.textContent = message;
			lastLog = '';
			showLog();
			updateLog.style.display = logOptions.style.display = 'none';
			return start().then(function(result) {
				starting = false;
				if (!result.started) {
					if (result.reason !== 'busy')
						throw new Error();
					ui.addNotification(null, E('p', {}, _('Another core task is running. This operation did not start. Try again when it finishes.')));
				}
				return refreshUpdate();
			}).catch(function() {
				starting = false;
				activeUpdate = false;
				setBusy(false);
				startError = failure;
				updateMessage.textContent = startError;
			});
		}

		function startUpdate(force) {
			return runUpdate(function() { return callStartCoreUpdate(force); }, _('Check...'), _('Unable to start update'));
		}

		async function uploadCore(file, digest) {
			var upload = await callPrepareCoreUpload();
			if (!upload.token || !upload.path)
				throw new Error();

			var started = false;
			try {
				var data = new FormData();
				data.append('sessionid', rpc.getSessionID());
				data.append('filename', upload.path);
				data.append('filedata', file);
				var response = await request.post(L.env.cgi_base + '/cgi-upload', data, {
					timeout: 0,
					progress: function(event) {
						if (event.lengthComputable && event.total > 0)
							updateMessage.textContent = _('Uploading core...') + ' ' + Math.floor(event.loaded * 100 / event.total) + '%';
					}
				});
				var receipt = response.json();
				if (!response.ok || !receipt || receipt.failure || Number(receipt.size) !== file.size)
					throw new Error();
				var result = await callStartCoreUpload(upload.token, digest);
				started = result.started;
				return result;
			} finally {
				if (!started)
					await callCancelCoreUpload(upload.token).catch(function() {});
			}
		}

		fileInput.addEventListener('change', updateSelection);
		digestInput.addEventListener('input', updateSelection);
		installButton.addEventListener('click', function() {
			var digest = selectedDigest();
			if (installButton.disabled || digest === null)
				return;
			var file = fileInput.files[0];
			ui.hideModal();
			fileInput.value = '';
			return runUpdate(function() { return uploadCore(file, digest); }, _('Uploading core...'), _('Unable to upload or install the core.'));
		});
		uploadButton.addEventListener('click', function() {
			if (uploadButton.disabled)
				return;
			fileInput.value = '';
			digestInput.value = '';
			updateSelection();
			ui.showModal(_('Upload core'), [
				E('p', {}, _('Choose an awg binary or the amneziawg-tools .tar.gz package for this device (up to 32 MiB). Use a trusted source.')),
				fileInput, fileError,
				E('div', { 'class': 'awg-upload-digest' }, [
					E('label', { 'for': digestInput.id }, _('File SHA-256 (optional)')),
					digestInput, digestError
				]),
				E('div', { 'class': 'right awg-modal-actions' }, [
					E('button', { 'class': 'btn cbi-button-neutral', 'type': 'button', 'click': ui.hideModal }, _('Cancel')), installButton
				])
			], 'cbi-modal', 'awg-modal');
		});
		updateButton.addEventListener('click', function() { return startUpdate(false); });
		forceButton.addEventListener('click', function() { return startUpdate(true); });
		poll.add(refreshUpdate, 3);

		var navCard = E('section', { 'class': 'cbi-section awg-compact-card' }, [
			E('h3', {}, _('Quick links')),
			E('div', { 'class': 'awg-card-content' }, [
				E('div', { 'class': 'awg-link-grid' }, [
					E('a', { 'class': 'awg-link-tile', 'href': L.url('admin/services/amneziawg/devices') }, [
						E('strong', {}, _('Devices')),
						E('span', {}, _('Add, disable, remove and show VPN configs and QR codes.'))
					]),
					E('a', { 'class': 'awg-link-tile', 'href': L.url('admin/services/amneziawg/configs') }, [
						E('strong', {}, _('Configs')),
						E('span', {}, _('Store and edit plain AmneziaWG config files.'))
					]),
					E('a', { 'class': 'awg-link-tile', 'href': L.url('admin/services/amneziawg/tunnels') }, [
						E('strong', {}, _('Tunnels')),
						E('span', {}, _('Create network interfaces and apply stored configs.'))
					])
				])
			])
		]);

		poll.add(refresh, 5);

		return base.pageRoot([
			statusCard,
			E('section', { 'class': 'cbi-section awg-compact-card' }, [
				E('h3', {}, _('Service control')),
				E('div', { 'class': 'awg-card-content' }, [
					E('div', { 'class': 'awg-service-controls' }, [ startBtn, stopBtn, restartBtn ])
				])
			]),
			E('section', { 'class': 'cbi-section awg-compact-card awg-ops-card' }, [
				E('h3', {}, _('Core operations')),
				E('div', { 'class': 'awg-card-content' }, [
					E('div', { 'class': 'awg-toolbar awg-service-controls' }, [ updateButton, forceButton, uploadButton ]),
					updateMessage,
					logOptions,
					updateLog
				])
			]),
			navCard,
			base.versionFooter()
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
