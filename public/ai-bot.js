'use strict';

/*
 * AI Bot — side navigation icon + chat panel for logged-in members.
 * Built by מעצבים טופ — https://meatsvim.top
 */

(function () {
	if (typeof window === 'undefined' || !window.app || app.inAdmin) {
		return;
	}

	var HISTORY_LIMIT = 8;
	var busy = false;
	var state = null;
	var ui = null;
	var navTries = 0;
	var booting = false;

	function esc(value) {
		return String(value == null ? '' : value)
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;')
			.replace(/'/g, '&#39;');
	}

	/**
	 * NodeBB's default profile picture is a "user icon": a round badge with the
	 * first letter of the name on one of twenty fixed colours, picked by the sum
	 * of the name's character codes (src/user/data.js -> iconBackgrounds).
	 * We reuse that exact palette and rule, so the bot's avatar looks like any
	 * other member's default avatar on the forum.
	 */
	var AVATAR_COLORS = [
		'#f44336', '#e91e63', '#9c27b0', '#673ab7', '#3f51b5', '#2196f3',
		'#009688', '#1b5e20', '#33691e', '#827717', '#e65100', '#ff5722',
		'#795548', '#607d8b', '#00bcd4', '#ffc107', '#8bc34a', '#9e9e9e',
		'#004d40', '#ad1457',
	];

	function avatarColor(name) {
		var text = String(name == null ? '' : name);
		var sum = 0;
		for (var i = 0; i < text.length; i += 1) {
			sum += text.charCodeAt(i);
		}
		return AVATAR_COLORS[sum % AVATAR_COLORS.length];
	}

	require(['api', 'translator'], function (api, translator) {
		var T = {
			contribute: translator.translate('[[ai-bot:contribute]]'),
			contributeTitle: translator.translate('[[ai-bot:contribute-title]]'),
			contributeContent: translator.translate('[[ai-bot:contribute-content]]'),
			contributeSend: translator.translate('[[ai-bot:contribute-send]]'),
			accepted: translator.translate('[[ai-bot:contribute-accepted]]'),
			rejected: translator.translate('[[ai-bot:contribute-rejected]]'),
			points: translator.translate('[[ai-bot:contribute-points]]'),
			errorUpstream: translator.translate('[[ai-bot:error-upstream]]'),
			errorEmpty: translator.translate('[[ai-bot:error-contribute-empty]]'),
		};

		function errorText(err) {
			var message = String((err && err.message) || '');
			if (message.indexOf('[[') === 0) {
				return translator.translate(message);
			}
			return message || T.errorUpstream;
		}

		function stateText(reason) {
			var message = String(reason || '');
			if (message.indexOf('[[') === 0) {
				return translator.translate(message);
			}
			return message || T.rejected;
		}

		boot();

		/**
		 * This script can run before NodeBB fills `app.user`, so the logged-in
		 * check belongs here (retried) and never at load time.
		 */
		function boot() {
			if (state || booting || !app.user || !app.user.uid) {
				return;
			}
			booting = true;
			api.get('/plugins/ai-bot/state').then(function (data) {
				booting = false;
				if (!data || !data.enabled) {
					return;
				}
				state = data;
				mount();
				attachNav();
				if (/(?:^|[?&])ai-bot=open(?:&|$)/.test(window.location.search)) {
					open();
				}
			}).catch(function () {
				// the bot is optional — stay silent and retry on the next event
				booting = false;
			});
		}

		/** Adds "פורום בוט" to the theme's side navigation. */
		function attachNav() {
			if (!state || document.getElementById('ab-nav-link')) {
				return;
			}
			var list = document.querySelector('#main-nav')
				|| document.querySelector('[component="navbar"] .navbar-nav')
				|| document.querySelector('.sidebar-left .navbar-nav')
				|| document.querySelector('#main-nav ul')
				|| document.querySelector('nav .navbar-nav');
			if (!list) {
				// themes differ (and sidebars can render late) — try again, but the
				// floating button below is always available anyway.
				if (navTries < 20) {
					navTries += 1;
					window.setTimeout(attachNav, 300);
				}
				return;
			}

			var item = document.createElement('li');
			item.className = 'nav-item';
			item.id = 'ab-nav-item';

			var link = document.createElement('a');
			link.id = 'ab-nav-link';
			link.className = 'nav-link';
			link.href = '#';
			link.setAttribute('role', 'button');
			link.setAttribute('title', state.title || 'פורום בוט');
			link.setAttribute('aria-label', state.title || 'פורום בוט');
			link.innerHTML = '<i class="fa fa-comments-o" aria-hidden="true"></i>'
				+ '<span class="ab-nav-text">' + esc(state.title || 'פורום בוט') + '</span>';
			link.addEventListener('click', function (event) {
				event.preventDefault();
				open();
			});

			item.appendChild(link);
			list.appendChild(item);
		}

		$(window).on('action:ajaxify.end', function () {
			boot();
			attachNav();
		});

		// The first ajaxify may have finished before this script was evaluated.
		[300, 900, 2000, 4000].forEach(function (delay) {
			window.setTimeout(function () {
				boot();
				attachNav();
			}, delay);
		});

		function mount() {
			if (document.querySelector('.ai-bot')) {
				return;
			}

			var contrib = state.canContribute
				? '<div class="ab-contrib" hidden>' +
					'<div class="ab-note">' + esc(T.contribute) +
						(state.repPerToken ? ' · <span class="ab-rep-inline">+' + esc(state.repPerToken) + '</span> ' + esc(T.points) : '') +
					'</div>' +
					'<input class="form-control form-control-sm ab-contrib-title" type="text" maxlength="120" placeholder="' + esc(T.contributeTitle) + '">' +
					'<textarea class="form-control form-control-sm ab-contrib-content" rows="3" maxlength="4000" placeholder="' + esc(T.contributeContent) + '"></textarea>' +
					'<div class="d-flex align-items-center gap-2 flex-wrap">' +
						'<button type="button" class="btn btn-sm btn-primary ab-contrib-send">' + esc(T.contributeSend) + '</button>' +
						'<span class="ab-note ab-contrib-status"></span>' +
					'</div>' +
				'</div>'
				: '';

			var avatarBg = avatarColor(state.title);

			var root = document.createElement('div');
			root.className = 'ai-bot';
			root.innerHTML =
				'<section class="ab-panel" hidden>' +
					'<header class="ab-head">' +
						'<div class="ab-avatar" style="background-color: ' + esc(avatarBg) + '">🤖</div>' +
						'<div class="ab-head-text">' +
							'<div class="ab-title">' + esc(state.title) + '</div>' +
							'<div class="ab-sub"><span class="ab-dot"></span>' + esc(state.subtitle) + '</div>' +
						'</div>' +
						(state.canContribute ? '<button type="button" class="ab-close ab-contrib-open" title="' + esc(T.contribute) + '" aria-label="' + esc(T.contribute) + '">✎</button>' : '') +
						'<button type="button" class="ab-close ab-hide" aria-label="×">×</button>' +
					'</header>' +
					'<div class="ab-body"></div>' +
					contrib +
					'<form class="ab-form">' +
						'<input class="ab-input" type="text" maxlength="2000" placeholder="' + esc(state.placeholder) + '" aria-label="' + esc(state.placeholder) + '">' +
						'<button class="ab-send" type="submit" aria-label="send">➤</button>' +
					'</form>' +
				'</section>' +
				'<button type="button" class="ab-toggle" style="background-color: ' + esc(avatarBg) + '" title="' + esc(state.title) + '" aria-label="' + esc(state.title) + '">🤖</button>';

			document.body.appendChild(root);

			var panel = root.querySelector('.ab-panel');
			var body = root.querySelector('.ab-body');
			var form = root.querySelector('.ab-form');
			var input = root.querySelector('.ab-input');
			var sendButton = root.querySelector('.ab-send');
			var contribBox = root.querySelector('.ab-contrib');
			var history = [];
			var greeted = false;

			ui = { root: root, open: open, close: close };
			panel.__ab = { body: body, input: input, history: history };

			function add(role, text) {
				var node = document.createElement('div');
				node.className = role === 'user' ? 'ab-msg ab-user' : (role === 'error' ? 'ab-msg ab-error' : 'ab-msg ab-bot');
				node.textContent = String(text == null ? '' : text);
				body.appendChild(node);
				body.scrollTop = body.scrollHeight;
				return node;
			}

			function open() {
				panel.hidden = false;
				if (!greeted) {
					greeted = true;
					if (state.welcome) {
						add('assistant', state.welcome);
					}
				}
				window.setTimeout(function () {
					input.focus();
				}, 60);
			}

			function close() {
				panel.hidden = true;
			}

			root.querySelector('.ab-toggle').addEventListener('click', function () {
				if (panel.hidden) {
					open();
				} else {
					close();
				}
			});
			root.querySelector('.ab-hide').addEventListener('click', close);

			form.addEventListener('submit', function (event) {
				event.preventDefault();
				var message = input.value.trim();
				if (!message || busy) {
					return;
				}

				busy = true;
				sendButton.disabled = true;
				input.value = '';
				add('user', message);

				var typing = document.createElement('div');
				typing.className = 'ab-typing';
				typing.textContent = '…';
				body.appendChild(typing);
				body.scrollTop = body.scrollHeight;

				api.post('/plugins/ai-bot/chat', {
					message: message,
					history: history.slice(-HISTORY_LIMIT),
				}).then(function (response) {
					var reply = (response && response.reply) || '';
					add('assistant', reply);
					history.push({ role: 'user', content: message });
					history.push({ role: 'assistant', content: reply });
					history = history.slice(-HISTORY_LIMIT);
				}).catch(function (err) {
					add('error', errorText(err));
				}).then(function () {
					typing.remove();
					busy = false;
					sendButton.disabled = false;
					input.focus();
					body.scrollTop = body.scrollHeight;
				});
			});

			if (contribBox) {
				var status = contribBox.querySelector('.ab-contrib-status');
				root.querySelector('.ab-contrib-open').addEventListener('click', function () {
					contribBox.hidden = !contribBox.hidden;
					if (!contribBox.hidden) {
						contribBox.querySelector('.ab-contrib-title').focus();
					}
				});

				contribBox.querySelector('.ab-contrib-send').addEventListener('click', function () {
					var title = contribBox.querySelector('.ab-contrib-title');
					var content = contribBox.querySelector('.ab-contrib-content');
					if (!title.value.trim() || !content.value.trim()) {
						status.textContent = T.errorEmpty;
						return;
					}

					var button = contribBox.querySelector('.ab-contrib-send');
					button.disabled = true;
					api.post('/plugins/ai-bot/contribute', {
						title: title.value.trim(),
						content: content.value.trim(),
					}).then(function (response) {
						if (response && response.accepted) {
							title.value = '';
							content.value = '';
							status.textContent = T.accepted + (response.points ? ' · +' + response.points + ' ' + T.points : '');
							if (typeof response.reputation === 'number') {
								state.reputation = response.reputation;
							}
						} else {
							status.textContent = stateText(response && response.reason);
						}
					}).catch(function (err) {
						status.textContent = errorText(err);
					}).then(function () {
						button.disabled = false;
					});
				});
			}
		}
	});
}());
