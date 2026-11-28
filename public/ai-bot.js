'use strict';

/*
 * AI Bot — floating assistant bubble for logged-in members.
 * Built by מעצבים טופ — https://meatsvim.top
 */

(function () {
	if (typeof window === 'undefined' || !window.app || !app.user || !app.user.uid || app.inAdmin) {
		return;
	}

	var HISTORY_LIMIT = 8;
	var busy = false;

	function esc(value) {
		return String(value == null ? '' : value)
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;')
			.replace(/"/g, '&quot;')
			.replace(/'/g, '&#39;');
	}

	require(['api', 'translator'], function (api, translator) {
		var T = {
			contribute: translator.translate('[[ai-bot:contribute]]'),
			contributeTitle: translator.translate('[[ai-bot:contribute-title]]'),
			contributeContent: translator.translate('[[ai-bot:contribute-content]]'),
			contributeSend: translator.translate('[[ai-bot:contribute-send]]'),
			contributeNote: translator.translate('[[ai-bot:contribute-note]]'),
			sentToStaff: translator.translate('[[ai-bot:sent-to-staff]]'),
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

		api.get('/plugins/ai-bot/state').then(function (state) {
			if (!state || !state.enabled || document.querySelector('.ai-bot')) {
				return;
			}
			mount(state);
		}).catch(function () {
			// the assistant is optional — stay silent when the state call fails
		});

		function mount(state) {
			var contrib = state.canContribute
				? '<div class="ab-contrib" hidden>' +
					'<div class="ab-note">' + esc(T.contribute) + '</div>' +
					'<input class="form-control form-control-sm ab-contrib-title" type="text" maxlength="120" placeholder="' + esc(T.contributeTitle) + '">' +
					'<textarea class="form-control form-control-sm ab-contrib-content" rows="2" maxlength="4000" placeholder="' + esc(T.contributeContent) + '"></textarea>' +
					'<div class="d-flex align-items-center gap-2">' +
						'<button type="button" class="btn btn-sm btn-primary ab-contrib-send">' + esc(T.contributeSend) + '</button>' +
						'<span class="ab-note ab-contrib-status">' + esc(T.contributeNote) + '</span>' +
					'</div>' +
				'</div>'
				: '';

			var root = document.createElement('div');
			root.className = 'ai-bot';
			root.innerHTML =
				'<section class="ab-panel" hidden>' +
					'<header class="ab-head">' +
						'<div class="ab-avatar">🤖</div>' +
						'<div class="ab-head-text">' +
							'<div class="ab-title">' + esc(state.title) + '</div>' +
							'<div class="ab-sub">' + esc(state.subtitle) + '</div>' +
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
				'<button type="button" class="ab-toggle" title="' + esc(state.title) + '" aria-label="' + esc(state.title) + '">🤖</button>';

			document.body.appendChild(root);

			var panel = root.querySelector('.ab-panel');
			var body = root.querySelector('.ab-body');
			var form = root.querySelector('.ab-form');
			var input = root.querySelector('.ab-input');
			var sendButton = root.querySelector('.ab-send');
			var contribBox = root.querySelector('.ab-contrib');
			var history = [];
			var greeted = false;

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

					api.post('/plugins/ai-bot/contribute', {
						title: title.value.trim(),
						content: content.value.trim(),
					}).then(function () {
						title.value = '';
						content.value = '';
						status.textContent = T.sentToStaff;
					}).catch(function (err) {
						status.textContent = errorText(err);
					});
				});
			}
		}
	});
}());
