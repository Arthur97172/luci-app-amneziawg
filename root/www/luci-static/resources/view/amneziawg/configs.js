'use strict';
'require view';
'require ui';
'require uci';
'require fs';
'require view/amneziawg/base as base';

/*
 * Configs: store plain AmneziaWG .conf files in /etc/amneziawg/configs and
 * apply them to network interfaces with proto "amneziawg".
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
		    tunnels = base.getTunnels();

		var rows = configs.map(function(c) {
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

		if (!rows.length)
			rows.push(E('tr', { 'class': 'tr awg-empty-row' }, E('td', {
				'class': 'td', 'colspan': 6
			}, E('em', {}, _('No configs yet. Add one by pasting a plain AmneziaWG config.')))));

		var table = E('table', { 'class': 'table cbi-section-table awg-table' }, [
			E('thead', {}, E('tr', { 'class': 'tr table-titles' }, [
				E('th', { 'class': 'th' }, _('Name')),
				E('th', { 'class': 'th' }, _('Endpoint')),
				E('th', { 'class': 'th' }, _('Address')),
				E('th', { 'class': 'th' }, _('Active on')),
				E('th', { 'class': 'th' }, _('Apply to tunnel')),
				E('th', { 'class': 'th' }, _('Actions'))
			])),
			E('tbody', {}, rows)
		]);

		L.dom.content(this.root, base.pageRoot([
			E('section', { 'class': 'cbi-section awg-compact-card' }, [
				E('h3', {}, _('Stored configs')),
				E('div', { 'class': 'awg-card-content' }, [
					E('p', { 'class': 'awg-muted' },
						_('Plain AmneziaWG configs are kept in %s. Use the Tunnels page to run them.').format(base.CONF_DIR)),
					E('div', { 'class': 'awg-table-wrap' }, [ table ]),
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
			]),
			base.versionFooter()
		]));
	},

	findConfig: function(name) {
		return (this.data[2] || []).filter(function(c) { return c.name == name; })[0];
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
