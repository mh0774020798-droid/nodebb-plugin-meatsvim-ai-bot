<div class="acp-page-container ai-bot-admin">
	<div component="settings/main/header" class="row border-bottom py-2 m-0 sticky-top acp-page-main-header align-items-center">
		<div class="col-12 col-md-8 px-0 mb-1 mb-md-0">
			<h4 class="fw-bold tracking-tight mb-0"><i class="fa fa-robot text-primary"></i> [[ai-bot:admin-title]]</h4>
			<p class="text-muted small mb-0">[[ai-bot:admin-subtitle]]</p>
		</div>
		<div class="col-12 col-md-4 px-0 px-md-3 text-md-end">
			<button id="ab-save" class="btn btn-primary btn-sm fw-semibold ff-secondary w-100 text-center text-nowrap">[[admin/admin:save-changes]]</button>
		</div>
	</div>

	<div class="row m-0">
		<div class="col-12 col-md-9 px-0 px-md-3 py-3">
			<div id="ab-data"
				class="d-none"
				data-settings="{settingsJSON}"
				data-haskey="{hasKey}"
				data-groups="{groupsJSON}"
				data-entries="{entriesJSON}"
				data-pending="{pendingJSON}"></div>

			<div class="mb-4">
				<h5 class="fw-bold tracking-tight settings-header">[[ai-bot:section-general]]</h5>
				<div class="form-check form-switch mb-3">
					<input class="form-check-input" type="checkbox" id="ab-enabled">
					<label class="form-check-label" for="ab-enabled">[[ai-bot:label-enabled]]</label>
					<p class="form-text mb-0">[[ai-bot:help-enabled]]</p>
				</div>
				<div class="row g-3">
					<div class="col-md-6">
						<label class="form-label" for="ab-title">[[ai-bot:label-title]]</label>
						<input type="text" id="ab-title" class="form-control">
					</div>
					<div class="col-md-6">
						<label class="form-label" for="ab-subtitle">[[ai-bot:label-subtitle]]</label>
						<input type="text" id="ab-subtitle" class="form-control">
					</div>
					<div class="col-12">
						<label class="form-label" for="ab-welcome">[[ai-bot:label-welcome]]</label>
						<textarea id="ab-welcome" class="form-control" rows="2"></textarea>
					</div>
					<div class="col-md-6">
						<label class="form-label" for="ab-placeholder">[[ai-bot:label-placeholder]]</label>
						<input type="text" id="ab-placeholder" class="form-control">
					</div>
				</div>
			</div>

			<div class="mb-4">
				<h5 class="fw-bold tracking-tight settings-header">[[ai-bot:section-model]]</h5>
				<p class="form-text mb-3">[[ai-bot:help-model]]</p>
				<div class="row g-3">
					<div class="col-md-6">
						<label class="form-label" for="ab-baseurl">[[ai-bot:label-baseurl]]</label>
						<input type="text" id="ab-baseurl" class="form-control" placeholder="https://api.openai.com/v1">
					</div>
					<div class="col-md-6">
						<label class="form-label" for="ab-model">[[ai-bot:label-model]]</label>
						<input type="text" id="ab-model" class="form-control" placeholder="gpt-4o-mini">
					</div>
					<div class="col-12">
						<label class="form-label" for="ab-apikey">[[ai-bot:label-apikey]]</label>
						<input type="password" id="ab-apikey" class="form-control" autocomplete="new-password">
					</div>
					<div class="col-md-4">
						<label class="form-label" for="ab-temperature">[[ai-bot:label-temperature]]</label>
						<input type="number" id="ab-temperature" class="form-control" min="0" max="2" step="0.1">
					</div>
					<div class="col-md-4">
						<label class="form-label" for="ab-maxtokens">[[ai-bot:label-maxtokens]]</label>
						<input type="number" id="ab-maxtokens" class="form-control" min="100" max="8000" step="50">
					</div>
					<div class="col-md-4">
						<label class="form-label" for="ab-rate">[[ai-bot:label-rate]]</label>
						<input type="number" id="ab-rate" class="form-control" min="0" step="1">
					</div>
					<div class="col-12">
						<div class="form-check form-switch">
							<input class="form-check-input" type="checkbox" id="ab-include">
							<label class="form-check-label" for="ab-include">[[ai-bot:label-include]]</label>
						</div>
						<p class="form-text mb-0">[[ai-bot:help-include]]</p>
					</div>
					<div class="col-12">
						<label class="form-label" for="ab-prompt">[[ai-bot:label-prompt]]</label>
						<textarea id="ab-prompt" class="form-control" rows="5"></textarea>
					</div>
				</div>
			</div>

			<div class="mb-4">
				<h5 class="fw-bold tracking-tight settings-header">[[ai-bot:section-knowledge]]</h5>
				<p class="form-text mb-2">[[ai-bot:help-knowledge]]</p>
				<textarea id="ab-guide" class="form-control font-monospace" rows="14"></textarea>
			</div>

			<div class="mb-4">
				<h5 class="fw-bold tracking-tight settings-header">[[ai-bot:section-entries]]</h5>
				<p class="form-text mb-2">[[ai-bot:help-entries]]</p>
				<div id="ab-entries" class="mb-3"></div>
				<div class="card">
					<div class="card-body">
						<input type="text" id="ab-entry-title" class="form-control mb-2" placeholder="[[ai-bot:contribute-title]]">
						<textarea id="ab-entry-content" class="form-control mb-2" rows="3" placeholder="[[ai-bot:contribute-content]]"></textarea>
						<button type="button" id="ab-entry-add" class="btn btn-outline-primary btn-sm">[[ai-bot:btn-add-entry]]</button>
					</div>
				</div>
			</div>

			<div class="mb-4">
				<h5 class="fw-bold tracking-tight settings-header">[[ai-bot:section-contributions]]</h5>
				<div class="mb-3">
					<label class="form-label">[[ai-bot:label-contribute-groups]]</label>
					<div id="ab-groups" class="d-flex flex-wrap gap-3"></div>
					<p class="form-text">[[ai-bot:help-contribute-groups]]</p>
				</div>
				<p class="form-text">[[ai-bot:help-pending]]</p>
				<div id="ab-pending"></div>
			</div>

			<p class="text-muted small">[[ai-bot:credit]] <a href="https://meatsvim.top" target="_blank" rel="noopener">מעצבים טופ</a></p>
		</div>
	</div>
</div>
