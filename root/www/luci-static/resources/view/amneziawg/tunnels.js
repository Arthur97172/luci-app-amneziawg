'use strict';
'require view';
'require ui';
'require uci';
'require fs';
'require view/amneziawg/base as base';

/*
 * Tunnels: network interfaces with proto "amneziawg", driven by the stored
 * plain configs and the LuCI network/UCI stack.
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

		var rows = tunnels.map(function(t) {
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

		if (!rows.length)
			rows.push(E('tr', { 'class': 'tr awg-empty-row' }, E('td', {
				'class': 'td', 'colspan': 7
			}, E('em', {}, _('No AmneziaWG tunnels yet.')))));

		var table = E('table', { 'class': 'table cbi-section-table awg-table' }, [
			E('thead', {}, E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('Tunnel')),
				E('th', { 'class': 'th' }, _('Status')),
				E('th', { 'class': 'th' }, _('Config')),
				E('th', { 'class': 'th' }, _('Endpoint')),
				E('th', { 'class': 'th' }, _('Last handshake')),
				E('th', { 'class': 'th' }, _('RX / TX')),
				E('th', { 'class': 'th' }, _('Actions'))
			])),
			E('tbody', {}, rows)
		]);

		L.dom.content(this.root, base.pageRoot([
			E('section', { 'class': 'cbi-section awg-compact-card' }, [
				E('h3', {}, _('Tunnels')),
				E('div', { 'class': 'awg-card-content' }, [
					E('p', { 'class': 'awg-muted' },
						_('Each tunnel is a network interface using the amneziawg protocol. Stored configs can be applied to any tunnel.')),
					E('div', { 'class': 'awg-table-wrap' }, [ table ]),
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
			base.versionFooter()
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
	}
});
