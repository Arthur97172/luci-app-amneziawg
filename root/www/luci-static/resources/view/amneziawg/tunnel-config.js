'use strict';
'require view';
'require ui';
'require uci';
'require fs';
'require view/amneziawg/base as base';

/*
 * Tunnel config: network interfaces with proto "amneziawg" and the stored
 * plain AmneziaWG .conf files that can be applied to them.
 */

return view.extend({
	handleSave: null,
	handleSaveApply: null,
	handleReset: null,

	load: function() {
		uci.unload([ 'network', 'firewall' ]);
		return Promise.all([
			uci.load('network'),
			L.resolveDefault(uci.load('firewall')),
			base.loadConfigs(),
			base.readStatus()
		]);
	},

	render: function(data) {
		this.data = data;
		this.root = E('div');
		this.draw();
		return this.root;
	},

	refresh: function() {
		var self = this;
		return this.load().then(function(d) {
			self.data = d;
			self.draw();
		});
	},

	draw: function() {
		var self = this,
		    configs = this.data[2],
		    status = this.data[3],
		    tunnels = base.getTunnels();

		/* ---------------- tunnels ---------------- */

		var tunnelRows = tunnels.map(function(t) {
			var name = t['.name'],
			    st = status[name] || {},
			    active = base.matchConfig(t, configs),
			    peers = base.getPeers(name),
			    sel = E('select', { 'class': 'cbi-input-select' },
				[ E('option', { 'value': '' }, _('— select config —')) ].concat(configs.map(function(c) {
					return E('option', {
						'value': c.name,
						'selected': active && active.name == c.name ? 'selected' : null
					}, c.name);
				})));

			var hs = st.handshake ? base.ago(st.handshake) : '—';

			return E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td', 'data-label': _('Tunnel') }, E('strong', {}, name)),
				E('td', { 'class': 'td', 'data-label': _('Status') }, E('span', {
					'class': 'awg-badge ' + (st.up ? 'awg-badge--ok' : 'awg-badge--neutral')
				}, st.up ? _('Up') : _('Down'))),
				E('td', { 'class': 'td', 'data-label': _('Config') }, [
					E('div', { 'class': 'awg-inline-control' }, [
						sel,
						E('button', {
							'class': 'btn cbi-button cbi-button-apply', 'type': 'button',
							'click': function() {
								if (!sel.value) {
									base.notify(_('Select a config first.'), 'warning');
									return;
								}
								self.showApply(sel.value, name);
							}
						}, _('Apply'))
					]),
					active ? E('div', { 'class': 'cbi-value-description' }, active.name)
						: E('div', { 'class': 'cbi-value-description' },
							peers.length ? _('Custom / unmanaged settings') : _('Not configured'))
				]),
				E('td', { 'class': 'td', 'data-label': _('Endpoint') },
					st.endpoint || (peers[0] && peers[0].endpoint_host
						? peers[0].endpoint_host + ':' + (peers[0].endpoint_port || '')
						: '—')),
				E('td', { 'class': 'td', 'data-label': _('Last handshake') }, hs),
				E('td', { 'class': 'td', 'data-label': _('RX / TX') },
					st.rx != null ? base.bytes(st.rx) + ' / ' + base.bytes(st.tx) : '—'),
				E('td', { 'class': 'td awg-actions-cell', 'data-label': _('Actions') },
					E('div', { 'class': 'awg-row-actions' }, [
						st.up
							? E('button', {
								'class': 'btn cbi-button cbi-button-neutral', 'type': 'button',
								'click': function() { self.ifaceCmd('/sbin/ifdown', name); }
							}, _('Stop'))
							: E('button', {
								'class': 'btn cbi-button cbi-button-positive', 'type': 'button',
								'click': function() { self.ifaceCmd('/sbin/ifup', name); }
							}, _('Start')),
						E('button', {
							'class': 'btn cbi-button cbi-button-remove', 'type': 'button',
							'click': function() { self.deleteTunnel(name); }
						}, _('Delete'))
					]))
			]);
		});

		if (!tunnelRows.length)
			tunnelRows.push(E('tr', { 'class': 'tr awg-empty-row' }, E('td', {
				'class': 'td', 'colspan': 7
			}, E('em', {}, _('No AmneziaWG tunnels yet.')))));

		var tunnelTable = E('table', { 'class': 'table cbi-section-table awg-table' }, [
			E('thead', {}, E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('Tunnel')),
				E('th', { 'class': 'th' }, _('Status')),
				E('th', { 'class': 'th' }, _('Config')),
				E('th', { 'class': 'th' }, _('Endpoint')),
				E('th', { 'class': 'th' }, _('Last handshake')),
				E('th', { 'class': 'th' }, _('RX / TX')),
				E('th', { 'class': 'th' }, _('Actions'))
			])),
			E('tbody', {}, tunnelRows)
		]);

		/* ---------------- stored configs ---------------- */

		var configRows = configs.map(function(c) {
			var users = tunnels.filter(function(t) {
				var m = base.matchConfig(t, configs);
				return m && m.name == c.name;
			}).map(function(t) { return t['.name']; });
			var p0 = c.parsed.peers[0] || {};
			var tsel = E('select', { 'class': 'cbi-input-select' }, tunnels.map(function(t) {
				return E('option', { 'value': t['.name'] }, t['.name']);
			}));

			return E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td', 'data-label': _('Name') }, E('strong', {}, c.name)),
				E('td', { 'class': 'td', 'data-label': _('Endpoint') }, E('code', { 'class': 'awg-code' }, p0.endpoint || '—')),
				E('td', { 'class': 'td', 'data-label': _('Address') }, E('code', { 'class': 'awg-code' }, c.parsed.iface.address || '—')),
				E('td', { 'class': 'td', 'data-label': _('Active on') }, users.join(', ') || '—'),
				E('td', { 'class': 'td', 'data-label': _('Apply to tunnel') }, tunnels.length ? E('div', { 'class': 'awg-inline-control' }, [
					tsel,
					E('button', {
						'class': 'btn cbi-button cbi-button-apply', 'type': 'button',
						'click': function() { self.showApply(c.name, tsel.value); }
					}, _('Apply'))
				]) : '—'),
				E('td', { 'class': 'td awg-actions-cell', 'data-label': _('Actions') },
					E('div', { 'class': 'awg-row-actions' }, [
						E('button', {
							'class': 'btn cbi-button cbi-button-edit', 'type': 'button',
							'click': function() { self.showEditor(c); }
						}, _('Edit')),
						E('button', {
							'class': 'btn cbi-button cbi-button-remove', 'type': 'button',
							'click': function() { self.deleteConfig(c, users); }
						}, _('Delete'))
					])
				)
			]);
		});

		if (!configRows.length)
			configRows.push(E('tr', { 'class': 'tr awg-empty-row' }, E('td', {
				'class': 'td', 'colspan': 6
			}, E('em', {}, _('No configs yet. Add one by pasting a plain AmneziaWG config.')))));

		var configTable = E('table', { 'class': 'table cbi-section-table awg-table' }, [
			E('thead', {}, E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('Name')),
				E('th', { 'class': 'th' }, _('Endpoint')),
				E('th', { 'class': 'th' }, _('Address')),
				E('th', { 'class': 'th' }, _('Active on')),
				E('th', { 'class': 'th' }, _('Apply to tunnel')),
				E('th', { 'class': 'th' }, _('Actions'))
			])),
			E('tbody', {}, configRows)
		]);

		var topbar = E('div', { 'class': 'awg-topbar awg-glass' }, [
			E('div', { 'class': 'awg-logo' }, base.icon('logo')),
			E('div', { 'class': 'awg-topbar-title-wrap' }, [
				E('div', { 'class': 'awg-topbar-title' }, _('Tunnel config')),
				E('div', { 'class': 'awg-topbar-sub' }, _('Manage AmneziaWG tunnels and stored configs'))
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
					E('h3', {}, [ base.icon('link'), ' ', _('Tunnels') ])
				]),
				E('div', { 'class': 'awg-card-block' }, [
					E('p', { 'class': 'awg-card-desc' },
						_('Each tunnel is a network interface using the amneziawg protocol. Stored configs can be applied to any tunnel.')),
					E('div', { 'class': 'awg-table-wrap' }, [ tunnelTable ]),
					E('div', { 'class': 'awg-toolbar awg-table-toolbar' }, [
						E('button', {
							'class': 'btn cbi-button cbi-button-add', 'type': 'button',
							'click': function() { self.showNewTunnel(); }
						}, _('Add tunnel')),
						E('button', {
							'class': 'btn cbi-button cbi-button-neutral', 'type': 'button',
							'click': function() { self.refresh(); }
						}, _('Refresh'))
					])
				])
			]),
			E('section', { 'class': 'awg-card awg-glass awg-install-card' }, [
				E('div', { 'class': 'awg-install-head' }, [
					E('h3', {}, [ base.icon('package'), ' ', _('Stored configs') ])
				]),
				E('div', { 'class': 'awg-card-block' }, [
					E('p', { 'class': 'awg-card-desc' },
						_('Plain AmneziaWG configs are kept in %s. Apply them to tunnels on this page.').format(base.CONF_DIR)),
					E('div', { 'class': 'awg-table-wrap' }, [ configTable ]),
					E('div', { 'class': 'awg-toolbar awg-table-toolbar' }, [
						E('button', {
							'class': 'btn cbi-button cbi-button-add', 'type': 'button',
							'click': function() { self.showEditor(null); }
						}, _('Add config')),
						E('button', {
							'class': 'btn cbi-button cbi-button-neutral', 'type': 'button',
							'click': function() { self.refresh(); }
						}, _('Refresh'))
					])
				])
			])
					]),
					base.versionFooter()
				])
			])
		]));
	},

	ifaceCmd: function(cmd, name) {
		var self = this;
		return fs.exec(cmd, [ name ]).catch(function() { return null; }).then(function() {
			return base.sleep(1500);
		}).then(function() {
			return self.refresh();
		}).catch(function(err) {
			base.notify(base.fromError(err), 'danger');
		});
	},

	findConfig: function(name) {
		return ((this.data[2] || []).filter(function(c) { return c.name == name; }))[0];
	},

	showApply: function(cfgName, tunnelName) {
		var self = this,
		    cfg = this.findConfig(cfgName),
		    peers = base.getPeers(tunnelName),
		    route = E('input', { 'type': 'checkbox' });

		if (!cfg) {
			base.notify(_('Config not found.'), 'danger');
			return;
		}
		route.checked = peers.length ? peers[0].route_allowed_ips == '1' : false;

		ui.showModal(_('Apply config'), [
			E('p', { 'class': 'awg-dialog-text' },
				_('Apply config “%s” to tunnel “%s”? Existing key, address and peer settings of the tunnel are replaced.').format(cfgName, tunnelName)),
			E('label', { 'class': 'awg-check-label' }, [
				route, ' ',
				_('Route Allowed IPs (a 0.0.0.0/0 config becomes the default route)')
			]),
			E('div', { 'class': 'right awg-modal-actions' }, [
				E('button', {
					'class': 'btn cbi-button-neutral', 'type': 'button',
					'click': ui.hideModal
				}, _('Cancel')),
				E('button', {
					'class': 'btn cbi-button-positive important', 'type': 'button',
					'click': function() {
						base.showBusy(_('Applying…'));
						var opts = { route: route.checked, description: cfgName };
						base.mutateTunnel(tunnelName, cfg.parsed, opts);
						base.reloadNetwork(opts.fwChanged, [ tunnelName ])
							.then(function() { ui.hideModal(); return self.refresh(); })
							.catch(function(err) {
								ui.hideModal();
								base.notify(base.fromError(err), 'danger');
							});
					}
				}, _('Apply'))
			])
		], 'cbi-modal', 'awg-modal');
	},

	showNewTunnel: function() {
		var self = this,
		    configs = this.data[2];

		if (!configs.length) {
			base.notify(_('Add a config first, then create a tunnel for it.'), 'warning');
			return;
		}

		var name = E('input', { 'class': 'cbi-input-text', 'type': 'text', 'placeholder': 'awg2' }),
		    cfg = E('select', { 'class': 'cbi-input-select' }, configs.map(function(c) {
			return E('option', { 'value': c.name }, c.name);
		    })),
		    zone = E('select', { 'class': 'cbi-input-select' }, [ E('option', { 'value': '' }, _('— none —')) ].concat(
			uci.sections('firewall', 'zone').map(function(z) {
				return E('option', { 'value': z.name }, z.name);
			}))),
		    route = E('input', { 'type': 'checkbox' });

		ui.showModal(_('Add tunnel'), [
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('Interface name')),
				E('div', { 'class': 'cbi-value-field' }, name)
			]),
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('Config')),
				E('div', { 'class': 'cbi-value-field' }, cfg)
			]),
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('Firewall zone')),
				E('div', { 'class': 'cbi-value-field' }, zone)
			]),
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('Route Allowed IPs')),
				E('div', { 'class': 'cbi-value-field' }, route)
			]),
			E('div', { 'class': 'right awg-modal-actions' }, [
				E('button', {
					'class': 'btn cbi-button-neutral', 'type': 'button',
					'click': ui.hideModal
				}, _('Cancel')),
				E('button', {
					'class': 'btn cbi-button-positive important', 'type': 'button',
					'click': function() {
						var n = name.value.trim();
						if (!base.validIfname(n)) {
							base.notify(_('Interface name: letters, digits, underscore; start with a letter; max 15 chars.'), 'warning');
							return;
						}
						if (uci.get('network', n) != null) {
							base.notify(_('An interface named “%s” already exists.').format(n), 'warning');
							return;
						}

						base.showBusy(_('Creating tunnel…'));
						var opts = { route: route.checked, zone: zone.value, description: cfg.value };
						base.mutateTunnel(n, self.findConfig(cfg.value).parsed, opts);
						base.reloadNetwork(opts.fwChanged, [ n ])
							.then(function() { ui.hideModal(); return self.refresh(); })
							.catch(function(err) {
								ui.hideModal();
								base.notify(base.fromError(err), 'danger');
							});
					}
				}, _('Create'))
			])
		], 'cbi-modal', 'awg-modal');
	},

	deleteTunnel: function(name) {
		var self = this;
		return base.confirmDialog(
			_('Delete tunnel'),
			_('Delete tunnel “%s”, its peers and its firewall zone membership? Stored configs are kept. Other rules (e.g. policy routing) that reference it are not changed.').format(name),
			_('Delete'), true
		).then(function(ok) {
			if (!ok)
				return;
			base.showBusy(_('Deleting…'));
			var fw = false;
			base.getPeers(name).forEach(function(p) { uci.remove('network', p['.name']); });
			uci.remove('network', name);
			uci.sections('firewall', 'zone').forEach(function(z) {
				var nets = base.asArray(z.network);
				if (nets.indexOf(name) >= 0) {
					uci.set('firewall', z['.name'], 'network', nets.filter(function(n) { return n != name; }));
					fw = true;
				}
			});
			return L.resolveDefault(fs.exec('/sbin/ifdown', [ name ]))
				.then(function() { return base.reloadNetwork(fw, []); })
				.then(function() { ui.hideModal(); return self.refresh(); })
				.catch(function(err) {
					ui.hideModal();
					base.notify(base.fromError(err), 'danger');
				});
		});
	},

	showEditor: function(cfg) {
		var self = this,
		    name = E('input', {
			'class': 'cbi-input-text', 'type': 'text',
			'value': cfg ? cfg.name : '', 'placeholder': 'config1'
		    }),
		    text = E('textarea', {
			'class': 'cbi-input-textarea awg-conf-textarea',
			'wrap': 'off', 'spellcheck': 'false',
			'placeholder': '[Interface]\nPrivateKey = …\nAddress = 10.2.0.2/32\nJc = 4\n…\n\n[Peer]\nPublicKey = …\nAllowedIPs = 0.0.0.0/0\nEndpoint = host:51820'
		    }, cfg ? cfg.text : ''),
		    file = E('input', { 'type': 'file', 'accept': '.conf,.txt,text/plain' }),
		    users = cfg ? base.getTunnels().filter(function(t) {
			var m = base.matchConfig(t, self.data[2]);
			return m && m.name == cfg.name;
		    }) : [],
		    reapply = E('input', { 'type': 'checkbox', 'checked': '' }),
		    oldRoute = {};

		users.forEach(function(t) {
			var p = base.getPeers(t['.name']);
			oldRoute[t['.name']] = p.length && p[0].route_allowed_ips == '1';
		});

		file.addEventListener('change', function() {
			var f = file.files[0];
			if (!f)
				return;
			var r = new FileReader();
			r.onload = function() {
				text.value = r.result;
				if (!name.value)
					name.value = f.name.replace(/\.(conf|txt)$/i, '').replace(/[^A-Za-z0-9_.-]/g, '_');
			};
			r.readAsText(f);
		});

		ui.showModal(cfg ? _('Edit config “%s”').format(cfg.name) : _('Add config'), [
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('Name')),
				E('div', { 'class': 'cbi-value-field' }, name)
			]),
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('Load from file')),
				E('div', { 'class': 'cbi-value-field' }, file)
			]),
			text,
			users.length ? E('label', { 'class': 'awg-check-label' }, [
				reapply, ' ',
				_('Re-apply to tunnel(s): %s').format(users.map(function(t) { return t['.name']; }).join(', '))
			]) : '',
			E('div', { 'class': 'right awg-modal-actions' }, [
				E('button', {
					'class': 'btn cbi-button-neutral', 'type': 'button',
					'click': ui.hideModal
				}, _('Cancel')),
				E('button', {
					'class': 'btn cbi-button-positive important', 'type': 'button',
					'click': function() {
						var n = name.value.trim(),
						    body = text.value.replace(/\r\n/g, '\n');
						if (!base.validName(n)) {
							base.notify(_('Name: letters, digits, dot, dash, underscore (max 40).'), 'warning');
							return;
						}
						var err = base.validateConf(body);
						if (err) {
							base.notify(err, 'warning');
							return;
						}
						if ((!cfg || cfg.name != n) && self.findConfig(n)) {
							base.notify(_('A config named “%s” already exists.').format(n), 'warning');
							return;
						}
						if (body.slice(-1) != '\n')
							body += '\n';

						base.showBusy(_('Saving…'));
						base.callWriteFile(base.CONF_DIR + '/' + n + '.conf', body, 384)
							.then(function() {
								return (cfg && cfg.name != n)
									? L.resolveDefault(fs.remove(base.CONF_DIR + '/' + cfg.name + '.conf'))
									: null;
							})
							.then(function() {
								if (!users.length || !reapply.checked)
									return;
								var parsed = base.parseConf(body), fw = false;
								users.forEach(function(t) {
									base.mutateTunnel(t['.name'], parsed, {
										route: oldRoute[t['.name']],
										description: n
									});
								});
								return base.reloadNetwork(fw, users.map(function(t) { return t['.name']; }));
							})
							.then(function() { ui.hideModal(); return self.refresh(); })
							.catch(function(err) {
								ui.hideModal();
								base.notify(base.fromError(err), 'danger');
							});
					}
				}, _('Save'))
			])
		], 'cbi-modal', 'awg-modal');
	},

	deleteConfig: function(cfg, users) {
		var self = this;
		var message = _('Delete config “%s”?').format(cfg.name);
		if (users.length)
			message += ' ' + _('It is active on %s; that tunnel keeps running with its current settings.').format(users.join(', '));

		return base.confirmDialog(_('Delete config'), message, _('Delete'), true)
			.then(function(ok) {
				if (!ok)
					return;
				return fs.remove(base.CONF_DIR + '/' + cfg.name + '.conf')
					.then(function() { return self.refresh(); })
					.catch(function(err) { base.notify(base.fromError(err), 'danger'); });
			});
	}
});
