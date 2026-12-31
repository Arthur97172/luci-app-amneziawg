'use strict';
'require view';
'require ui';
'require dom';
'require uqr';
'require view/amneziawg/base as base';

/*
 * Devices: server-side peer management (UCI /etc/config/amneziawg).
 */

function parsePeers(text) {
	var peers = [];
	(text || '').split(/\r?\n/).forEach(function(l) {
		var p = l.split('|');
		if (p.length < 7)
			return;
		peers.push({
			id: p[0], name: p[1], ip: p[2],
			hs: p[3], rx: p[4], tx: p[5],
			en: p[6] === '1',
			route: (p[7] || 'full')
		});
	});
	return peers;
}

function copyText(text) {
	if (navigator.clipboard && window.isSecureContext)
		return navigator.clipboard.writeText(text);
	return new Promise(function(resolve, reject) {
		try {
			var ta = document.createElement('textarea');
			ta.value = text;
			ta.style.position = 'fixed';
			ta.style.opacity = '0';
			document.body.appendChild(ta);
			ta.select();
			var ok = document.execCommand('copy');
			document.body.removeChild(ta);
			ok ? resolve() : reject(new Error('copy failed'));
		} catch (e) {
			reject(e);
		}
	});
}

return view.extend({
	load: function() {
		return Promise.all([
			base.manage([ 'status' ]),
			base.manage([ 'peers' ])
		]);
	},

	render: function(data) {
		this.status = base.kv(data[0]);
		this.peers = parsePeers(data[1]);
		this.root = E('div');
		this.draw();
		return this.root;
	},

	refresh: function() {
		var self = this;
		return Promise.all([
			base.manage([ 'status' ]),
			base.manage([ 'peers' ])
		]).then(function(r) {
			self.status = base.kv(r[0]);
			self.peers = parsePeers(r[1]);
			self.draw();
		});
	},

	draw: function() {
		var self = this;
		var up = this.status.state === 'up';

		var rows = this.peers.map(function(p) {
			var routeLabel = p.route === 'full' ? _('Full') : _('Split');
			return E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td', 'data-label': _('Name') }, [
					E('strong', {}, p.name),
					p.en ? '' : E('span', { 'class': 'awg-badge awg-badge--neutral awg-badge--inline' }, _('Disabled'))
				]),
				E('td', { 'class': 'td', 'data-label': _('IP address') }, E('code', { 'class': 'awg-code' }, p.ip + '/32')),
				E('td', { 'class': 'td', 'data-label': _('Mode') }, E('span', {
					'class': 'awg-badge ' + (p.route === 'full' ? 'awg-badge--info' : 'awg-badge--neutral')
				}, routeLabel)),
				E('td', { 'class': 'td', 'data-label': _('Last handshake') }, base.ago(p.hs)),
				E('td', { 'class': 'td', 'data-label': _('RX') }, base.bytes(p.rx)),
				E('td', { 'class': 'td', 'data-label': _('TX') }, base.bytes(p.tx)),
				E('td', { 'class': 'td awg-actions-cell', 'data-label': _('Actions') },
					E('div', { 'class': 'awg-row-actions' }, [
						E('button', {
							'class': 'btn cbi-button cbi-button-action', 'type': 'button',
							'click': function() { self.showConfig(p); }
						}, _('Config / QR')),
						E('button', {
							'class': 'btn cbi-button cbi-button-neutral', 'type': 'button',
							'click': function() { self.togglePeer(p); }
						}, p.en ? _('Disable') : _('Enable')),
						E('button', {
							'class': 'btn cbi-button cbi-button-remove', 'type': 'button',
							'click': function() { self.deletePeer(p); }
						}, _('Delete'))
					])
				)
			]);
		});

		if (!rows.length)
			rows.push(E('tr', { 'class': 'tr awg-empty-row' }, E('td', {
				'class': 'td', 'colspan': 7
			}, E('em', {}, _('No devices yet. Add one below.')))));

		var table = E('table', { 'class': 'table cbi-section-table awg-table' }, [
			E('thead', {}, E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('Name')),
				E('th', { 'class': 'th' }, _('IP address')),
				E('th', { 'class': 'th' }, _('Mode')),
				E('th', { 'class': 'th' }, _('Last handshake')),
				E('th', { 'class': 'th' }, _('RX')),
				E('th', { 'class': 'th' }, _('TX')),
				E('th', { 'class': 'th' }, _('Actions'))
			])),
			E('tbody', {}, rows)
		]);

		var nameInput = E('input', {
			'type': 'text', 'class': 'cbi-input-text',
			'placeholder': 'phone / laptop', 'maxlength': 24
		});
		var routeSel = E('select', { 'class': 'cbi-input-select' }, [
			E('option', { 'value': 'full' }, _('Full — all traffic goes through the router')),
			E('option', { 'value': 'split' }, _('Split — only the router LAN and VPN subnet'))
		]);
		var addBtn = E('button', {
			'class': 'btn cbi-button cbi-button-add', 'type': 'button',
			'click': function() {
				var n = (nameInput.value || '').trim();
				if (!n) {
					base.notify(_('Enter a device name first.'), 'warning');
					return;
				}
				addBtn.disabled = true;
				base.manage([ 'add', n, routeSel.value ]).then(function(out) {
					addBtn.disabled = false;
					if (!out || out.indexOf('err:exec') === 0) {
						base.notifyResult(out);
						return;
					}
					var res = base.parseResult(out);
					if (res.ok) {
						base.notify(_('Device added: %s').format(res.detail || n), 'info');
						nameInput.value = '';
						return self.refresh();
					}
					base.notifyResult(out);
				});
			}
		}, _('Add device'));

		var topbar = E('div', { 'class': 'awg-topbar awg-glass' }, [
			E('div', { 'class': 'awg-logo' }, base.icon('logo')),
			E('div', { 'class': 'awg-topbar-title-wrap' }, [
				E('div', { 'class': 'awg-topbar-title' }, _('Node settings')),
				E('div', { 'class': 'awg-topbar-sub' }, _('Manage server devices and their client configurations'))
			]),
			E('span', { 'class': 'awg-spacer' }),
			E('span', { 'class': 'awg-badge awg-badge--info' }, base.pluginVersion)
		]);

		L.dom.content(this.root, base.pageRoot([
			E('div', { 'class': 'awg-shell' }, [
				E('div', { 'class': 'awg-wrap' }, [
					topbar,
					E('main', { 'class': 'awg-main' }, [
			E('section', { 'class': 'awg-card awg-glass awg-install-card' }, [
				E('div', { 'class': 'awg-install-head' }, [
					E('h3', {}, [ base.icon('server'), ' ', _('Add device') ])
				]),
				E('div', { 'class': 'awg-card-block' }, [
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, _('Device name')),
						E('div', { 'class': 'cbi-value-field' }, [
							nameInput,
							E('div', { 'class': 'cbi-value-description' },
								_('Letters, digits, underscore and dash only. The IP address and keys are generated automatically.'))
						])
					]),
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, _('Purpose')),
						E('div', { 'class': 'cbi-value-field' }, [
							routeSel,
							E('div', { 'class': 'cbi-value-description' },
								_('Full: all traffic from the device exits through this router. Split: only the router LAN and VPN subnet are reachable.'))
						])
					]),
					E('div', { 'class': 'awg-form-actions' }, [ addBtn ])
				])
			]),
			E('section', { 'class': 'awg-card awg-glass awg-install-card' }, [
				E('div', { 'class': 'awg-install-head' }, [
					E('h3', {}, [ base.icon('server'), ' ', _('Device list') ])
				]),
				E('div', { 'class': 'awg-card-block awg-table-wrap' }, [
					table,
					E('div', { 'class': 'awg-toolbar awg-table-toolbar' }, [
						E('button', {
							'class': 'btn cbi-button cbi-button-neutral', 'type': 'button',
							'click': function() { self.refresh(); }
						}, _('Refresh')),
						E('span', { 'class': 'awg-muted' }, up ? _('The server is running.') : _('The server is stopped.'))
					])
				])
			])
					]),
					base.versionFooter()
				])
			])
		]));
	},

	togglePeer: function(p) {
		var self = this;
		return base.manage([ 'toggle', p.id ]).then(function(out) {
			var res = base.parseResult(out);
			if (res.ok) {
				base.notify(res.detail === 'enabled' ? _('Device enabled.') : _('Device disabled.'), 'info');
				return self.refresh();
			}
			base.notifyResult(out);
		});
	},

	deletePeer: function(p) {
		var self = this;
		return base.confirmDialog(
			_('Delete device'),
			_('Delete device “%s”? Its generated config will stop working.').format(p.name),
			_('Delete'), true
		).then(function(ok) {
			if (!ok)
				return;
			return base.manage([ 'del', p.id ]).then(function(out) {
				var res = base.parseResult(out);
				if (res.ok) {
					base.notify(_('Device deleted.'), 'info');
					return self.refresh();
				}
				base.notifyResult(out);
			});
		});
	},

	showConfig: function(p) {
		var mode = p.route === 'full' ? 'full' : 'split';

		var qrBox = E('div', { 'class': 'awg-qr' });
		var qrFallback = E('div', { 'class': 'awg-qr-fallback' }, _('QR code is unavailable.'));
		var ta = E('textarea', {
			'class': 'cbi-input-textarea awg-conf-textarea',
			'readonly': 'readonly', 'rows': 18, 'wrap': 'off', 'spellcheck': 'false'
		});
		var msg = E('div', { 'class': 'awg-muted awg-inline-note' });

		function renderQr(text) {
			qrBox.innerHTML = '';
			if (!text)
				return false;
			try {
				var svg = uqr.renderSVG(text, {
					pixelSize: 4,
					whiteColor: '#ffffff',
					blackColor: '#111111'
				});
				dom.content(qrBox, Object.assign(E(svg), {
					style: 'display:block;width:100%;height:auto'
				}));
				return true;
			} catch (e) {
				return false;
			}
		}

		function loadConf() {
			return base.manage([ 'conf', p.id, mode ]).then(function(raw) {
				var conf = (raw || '').trim();
				if (conf.indexOf('err:') === 0) {
					var err = base.messageForCode(conf.substring(4).split(':')[0]);
					msg.textContent = err;
					ta.value = '';
					qrBox.style.display = 'none';
					qrFallback.style.display = '';
					qrFallback.textContent = err;
				}
				else {
					msg.textContent = '';
					ta.value = conf;
					var ok = renderQr(conf);
					qrBox.style.display = ok ? '' : 'none';
					qrFallback.style.display = ok ? 'none' : '';
				}
			});
		}

		var sel = E('select', {
			'class': 'cbi-input-select',
			'change': function(ev) {
				mode = ev.target.value;
				base.manage([ 'route', p.id, mode ]).then(loadConf);
			}
		}, [
			E('option', { 'value': 'full', 'selected': mode === 'full' ? 'selected' : null }, _('Full — all traffic goes through the router')),
			E('option', { 'value': 'split', 'selected': mode === 'split' ? 'selected' : null }, _('Split — only the router LAN and VPN subnet'))
		]);

		var copyBtn = E('button', {
			'class': 'btn cbi-button cbi-button-neutral', 'type': 'button',
			'click': function() {
				copyText(ta.value).then(function() {
					base.notify(_('Configuration copied.'), 'info');
				}).catch(function() {
					base.notify(_('Copy failed. Select the text and copy it manually.'), 'warning');
				});
			}
		}, _('Copy configuration'));

		loadConf().then(function() {
			ui.showModal(_('Device config — %s').format(p.name), [
				E('div', { 'class': 'cbi-value' }, [
					E('label', { 'class': 'cbi-value-title' }, _('Routing mode')),
					E('div', { 'class': 'cbi-value-field' }, [
						sel,
						E('div', { 'class': 'cbi-value-description' },
							_('Full: every packet from the device exits through this router. Split: only the router LAN and VPN subnet.'))
					])
				]),
				msg,
				E('div', { 'class': 'awg-qr-wrap' }, [ qrBox, qrFallback ]),
				E('p', { 'class': 'cbi-value-description awg-center' },
					_('Import this profile in the AmneziaVPN app by scanning the QR code.')),
				ta,
				E('div', { 'class': 'right awg-modal-actions' }, [
					copyBtn,
					E('button', {
						'class': 'btn cbi-button-neutral', 'type': 'button',
						'click': function() { ui.hideModal(); }
					}, _('Close'))
				])
			], 'cbi-modal', 'awg-modal');
		});
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
