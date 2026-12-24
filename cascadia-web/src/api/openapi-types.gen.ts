// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Cascadia PLM LLC

/**
 * GENERATED FILE — do not edit.
 *
 * Derived from docs/api/openapi.v1.json (community view) by
 * scripts/generate-api-types.mjs. Regenerate with `npm run types:openapi`;
 * CI fails on drift via `npm run types:openapi:check`.
 *
 * Coverage note: the snapshot documents success-response schemas on a
 * minority of operations, so most `paths` entries carry only error
 * envelopes for now. As the API workstream annotates `responses` on more
 * routes, their types appear here on the next regeneration — consume them
 * via the helpers in ./typed.ts.
 */

export interface paths {
    "/api/v1/admin/ai-settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AdminAiSettings"];
        put?: never;
        post: operations["postApiV1AdminAiSettings"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/ai-settings/models": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * List models available from an AI provider
         * @description Queries the provider’s own list-models endpoint. Falls back to the stored settings key, then the environment key, when no plaintext key is supplied. Returns 503 if the provider is unreachable or rejects the key.
         */
        post: operations["postApiV1AdminAiSettingsModels"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/ai-settings/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AdminAiSettingsTest"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/api-key-policy": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AdminApiKeyPolicy"];
        put: operations["putApiV1AdminApiKeyPolicy"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/api-keys": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AdminApiKeys"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/api-keys/{keyId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["deleteApiV1AdminApiKeysByKeyId"];
        options?: never;
        head?: never;
        patch: operations["patchApiV1AdminApiKeysByKeyId"];
        trace?: never;
    };
    "/api/v1/admin/api-keys/{keyId}/activity": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AdminApiKeysByKeyIdActivity"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/api-keys/{keyId}/disable": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AdminApiKeysByKeyIdDisable"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/api-keys/{keyId}/enable": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AdminApiKeysByKeyIdEnable"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/cad-settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AdminCadSettings"];
        put?: never;
        post: operations["postApiV1AdminCadSettings"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/cad-settings/test": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AdminCadSettingsTest"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/component-catalog": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AdminComponentCatalog"];
        put?: never;
        post: operations["postApiV1AdminComponentCatalog"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/component-catalog/categories": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AdminComponentCatalogCategories"];
        put?: never;
        post: operations["postApiV1AdminComponentCatalogCategories"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/component-catalog/categories/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["putApiV1AdminComponentCatalogCategoriesById"];
        post?: never;
        delete: operations["deleteApiV1AdminComponentCatalogCategoriesById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/component-catalog/import": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AdminComponentCatalogImport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/component-catalog/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AdminComponentCatalogById"];
        put: operations["putApiV1AdminComponentCatalogById"];
        post?: never;
        delete: operations["deleteApiV1AdminComponentCatalogById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/connected-apps": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AdminConnectedApps"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/connected-apps/{appId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["deleteApiV1AdminConnectedAppsByAppId"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/item-type-configs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AdminItemTypeConfigs"];
        put?: never;
        post: operations["postApiV1AdminItemTypeConfigs"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/item-type-configs/{itemType}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AdminItemTypeConfigsByItemType"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/jobs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AdminJobs"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/jobs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AdminJobsById"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/jobs/{id}/cancel": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AdminJobsByIdCancel"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/jobs/{id}/retry": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AdminJobsByIdRetry"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/reload-config": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AdminReloadConfig"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AdminSettings"];
        put?: never;
        post: operations["postApiV1AdminSettings"];
        delete: operations["deleteApiV1AdminSettings"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/thread-cache/cleanup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AdminThreadCacheCleanup"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/thread-cache/clear": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AdminThreadCacheClear"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/thread-cache/stats": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AdminThreadCacheStats"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/thread-cache/warm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AdminThreadCacheWarm"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/vault-config": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AdminVaultConfig"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/chat": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AiChat"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/confirmations/respond": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Approve or cancel a write the assistant previewed */
        post: operations["postApiV1AiConfirmationsRespond"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/dialogs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get the payload behind a chat dialog button */
        get: operations["getApiV1AiDialogsById"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AiSessions"];
        put?: never;
        post: operations["postApiV1AiSessions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/sessions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AiSessionsById"];
        put?: never;
        post?: never;
        delete: operations["deleteApiV1AiSessionsById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/sessions/{id}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AiSessionsByIdMessages"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/ai/settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AiSettings"];
        put: operations["putApiV1AiSettings"];
        post: operations["postApiV1AiSettings"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/api-keys": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AuthApiKeys"];
        put?: never;
        post: operations["postApiV1AuthApiKeys"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/api-keys/{keyId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["deleteApiV1AuthApiKeysByKeyId"];
        options?: never;
        head?: never;
        patch: operations["patchApiV1AuthApiKeysByKeyId"];
        trace?: never;
    };
    "/api/v1/auth/api-keys/{keyId}/activity": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AuthApiKeysByKeyIdActivity"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/api-keys/{keyId}/disable": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AuthApiKeysByKeyIdDisable"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/api-keys/{keyId}/enable": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AuthApiKeysByKeyIdEnable"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/api-keys/{keyId}/rotate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AuthApiKeysByKeyIdRotate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/callback/github": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AuthCallbackGithub"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/callback/google": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AuthCallbackGoogle"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/connected-apps": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the apps you have connected */
        get: operations["getApiV1AuthConnectedApps"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/connected-apps/request": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Describe an app that is asking to connect */
        get: operations["getApiV1AuthConnectedAppsRequest"];
        put?: never;
        /**
         * Approve or refuse an app that is asking to connect
         * @description Returns the address to send the browser to, which is the app’s own.
         */
        post: operations["postApiV1AuthConnectedAppsRequest"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/connected-apps/{appId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Disconnect an app */
        delete: operations["deleteApiV1AuthConnectedAppsByAppId"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/github": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AuthGithub"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/google": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AuthGoogle"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AuthLogin"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1AuthLogout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["putApiV1AuthPassword"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/permissions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AuthPermissions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/providers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Which OAuth providers are configured
         * @description Drives which sign-in buttons the login page offers. Fixed at process start from the environment.
         */
        get: operations["getApiV1AuthProviders"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/session": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1AuthSession"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/branch-items/{id}/pull-from-main": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1BranchItemsByIdPullFromMain"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/branch-items/{id}/rebase": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1BranchItemsByIdRebase"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/branches/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1BranchesById"];
        put: operations["putApiV1BranchesById"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/branches/{id}/commits": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1BranchesByIdCommits"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/branches/{id}/items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1BranchesByIdItems"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/branches/{id}/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1BranchesByIdStatus"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrders"];
        put?: never;
        /** Create a change order against one or more designs */
        post: operations["postApiV1ChangeOrders"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/editable": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersEditable"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersById"];
        put: operations["putApiV1ChangeOrdersById"];
        post?: never;
        delete: operations["deleteApiV1ChangeOrdersById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/affected-items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdAffectedItems"];
        put?: never;
        /**
         * Add one or more affected items to a change order
         * @description Also links the designs that hold usage copies of an item that is not a first release, as far as the caller and the creator of the change order may open them. `hasRestricted` says that others were left out.
         */
        post: operations["postApiV1ChangeOrdersByIdAffectedItems"];
        /**
         * Remove an affected item from a change order
         * @description Address the affected-items row with itemId, or the logical item with itemMasterId. Set discardBranchChanges=true to discard its ECO working copy and checkout as well.
         */
        delete: operations["deleteApiV1ChangeOrdersByIdAffectedItems"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/affected-items/preview": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Preview the change actions available for items */
        post: operations["postApiV1ChangeOrdersByIdAffectedItemsPreview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/affected-items/{affectedItemId}/initial-revision": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Set an imported baseline revision for an affected item */
        patch: operations["patchApiV1ChangeOrdersByIdAffectedItemsByAffectedItemIdInitialRevision"];
        trace?: never;
    };
    "/api/v1/change-orders/{id}/approvals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdApprovals"];
        put?: never;
        post: operations["postApiV1ChangeOrdersByIdApprovals"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/approvals/can-approve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdApprovalsCanApprove"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/approvals/{stateId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdApprovalsByStateId"];
        put?: never;
        post: operations["postApiV1ChangeOrdersByIdApprovalsByStateId"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/bom-changes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ChangeOrdersByIdBomChanges"];
        delete: operations["deleteApiV1ChangeOrdersByIdBomChanges"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/branch-history": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdBranchHistory"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/branch-history/graph": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdBranchHistoryGraph"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/checkout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ChangeOrdersByIdCheckout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/conflict-reviews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdConflictReviews"];
        put?: never;
        post: operations["postApiV1ChangeOrdersByIdConflictReviews"];
        delete: operations["deleteApiV1ChangeOrdersByIdConflictReviews"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/conflicts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdConflicts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/designs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdDesigns"];
        put?: never;
        post: operations["postApiV1ChangeOrdersByIdDesigns"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/designs/{designId}/structure": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdDesignsByDesignIdStructure"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/impact-assessment": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdImpactAssessment"];
        put?: never;
        post: operations["postApiV1ChangeOrdersByIdImpactAssessment"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/items/{itemId}/ancestors": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdItemsByItemIdAncestors"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/release": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdRelease"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/resolve-conflicts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ChangeOrdersByIdResolveConflicts"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/risks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdRisks"];
        put?: never;
        post: operations["postApiV1ChangeOrdersByIdRisks"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdSummary"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/workflow": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdWorkflow"];
        put?: never;
        post: operations["postApiV1ChangeOrdersByIdWorkflow"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/workflow/history": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdWorkflowHistory"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/workflow/states/{stateId}/approvers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdWorkflowStatesByStateIdApprovers"];
        put: operations["putApiV1ChangeOrdersByIdWorkflowStatesByStateIdApprovers"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/workflow/structure": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdWorkflowStructure"];
        put: operations["putApiV1ChangeOrdersByIdWorkflowStructure"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/workflow/transition": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ChangeOrdersByIdWorkflowTransition"];
        put?: never;
        post: operations["postApiV1ChangeOrdersByIdWorkflowTransition"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/change-orders/{id}/workflow/validate-transition": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ChangeOrdersByIdWorkflowValidateTransition"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/commits/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1CommitsById"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/commits/{id}/diff": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1CommitsByIdDiff"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/commits/{id}/items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1CommitsByIdItems"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/dashboard/charts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DashboardCharts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/dashboard/stats": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DashboardStats"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/design-engine/sessions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignEngineSessions"];
        put?: never;
        post: operations["postApiV1DesignEngineSessions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/design-engine/sessions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignEngineSessionsById"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch: operations["patchApiV1DesignEngineSessionsById"];
        trace?: never;
    };
    "/api/v1/design-engine/sessions/{id}/files": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignEngineSessionsByIdFiles"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/design-engine/sessions/{id}/files/{fileId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignEngineSessionsByIdFilesByFileId"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/design-engine/sessions/{id}/fork": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1DesignEngineSessionsByIdFork"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/design-engine/sessions/{id}/materialize": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignEngineSessionsByIdMaterialize"];
        put?: never;
        post: operations["postApiV1DesignEngineSessionsByIdMaterialize"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/design-engine/sessions/{id}/snapshots": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignEngineSessionsByIdSnapshots"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/design-engine/sessions/{id}/snapshots/{snapshotId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignEngineSessionsByIdSnapshotsBySnapshotId"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/design-engine/sessions/{id}/stream": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1DesignEngineSessionsByIdStream"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/design-engine/sessions/{id}/variant": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Start a variant of a finished design session
         * @description Creates a new session that begins with the requirements, BOM and geometry of a materialized session and one sentence saying what is different. It re-enters at requirements; parts the change leaves alone are shared with the source design.
         */
        post: operations["postApiV1DesignEngineSessionsByIdVariant"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1Designs"];
        put?: never;
        /**
         * Create a design
         * @description With `programId`, the caller needs the `canManageDesigns` flag on their membership of that program (or cross-program authority). Without one, the global `designs:create` permission. Creating a design also creates its `main` branch and initial commit.
         */
        post: operations["postApiV1Designs"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/families": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignsFamilies"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{designId}/architecture": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * System architecture of a design
         * @description The DECOMPOSES tree of the design's system elements at a version context — main as it stands when no context is given, else the branch, tag or commit named — each element with its ports, the items that realize it and the requirements allocated to it; the design's interfaces with the ports they attach to; and the saved layout of the block diagram. Links are resolved and judged the way the requirements matrix resolves and judges them.
         */
        get: operations["getApiV1DesignsByDesignIdArchitecture"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{designId}/architecture/interface-ends/{relationshipId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Detach an interface from a system element
         * @description Removes one end, named by the relationshipId the architecture read lists it under at the context being edited. The interface itself stays.
         */
        delete: operations["deleteApiV1DesignsByDesignIdArchitectureInterfaceEndsByRelationshipId"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{designId}/architecture/interfaces": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create an interface joining system elements
         * @description Creates an Interface item in the design and attaches it to each end — the block diagram's "draw a line". An end names an element and either one of its ports or a port to create on it; each end names a different element, and an interface may have more than two (a bus). Creating a port is an edit of that element and needs it to be editable; attaching is an edit of the interface alone. Pass branchId to write inside an ECO.
         */
        post: operations["postApiV1DesignsByDesignIdArchitectureInterfaces"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{designId}/architecture/interfaces/{interfaceId}/ends": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Attach an interface to one more system element
         * @description Adds an end to an existing interface — how a line becomes a bus. Refused when the interface already attaches to that element. Pass branchId to write inside an ECO, where the interface must be editable on that branch.
         */
        post: operations["postApiV1DesignsByDesignIdArchitectureInterfacesByInterfaceIdEnds"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{designId}/architecture/layout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Save the block positions of a design's architecture diagram
         * @description Saves positions keyed by master id — of a system element, relative to the block it sits inside, or of an interface drawn as a bus node. Merged into what is stored: a block not named keeps its position. Presentation only: one layout per design, shared by every branch and tag, unversioned and outside change control — no checkout is needed to move a block.
         */
        put: operations["putApiV1DesignsByDesignIdArchitectureLayout"];
        post?: never;
        /**
         * Reset the layout of a design's architecture diagram
         * @description Forgets every saved block position, so the diagram arranges itself automatically again.
         */
        delete: operations["deleteApiV1DesignsByDesignIdArchitectureLayout"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{designId}/gap-analysis": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignsByDesignIdGapAnalysis"];
        put?: never;
        post: operations["postApiV1DesignsByDesignIdGapAnalysis"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{designId}/requirements-coverage": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignsByDesignIdRequirementsCoverage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{designId}/requirements-export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignsByDesignIdRequirementsExport"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{designId}/rtm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Requirements traceability matrix for a design
         * @description Every requirement of the design with what it is allocated to, what satisfies it and what verifies it, read at a version context: main as it stands when no context is given, else the branch, tag or commit named. Each link carries its suspect state, each row the one "verified" rule and its gaps, and the totals count rows. A tag is the compliance snapshot: claims are judged against the rows the tag holds.
         */
        get: operations["getApiV1DesignsByDesignIdRtm"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{designId}/test-coverage": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignsByDesignIdTestCoverage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{designId}/verification-gaps": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignsByDesignIdVerificationGaps"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignsById"];
        put: operations["putApiV1DesignsById"];
        post?: never;
        delete: operations["deleteApiV1DesignsById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{id}/branches": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignsByIdBranches"];
        put?: never;
        post: operations["postApiV1DesignsByIdBranches"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{id}/change-orders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the change orders whose branches belong to this design */
        get: operations["getApiV1DesignsByIdChangeOrders"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{id}/clone": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1DesignsByIdClone"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{id}/cross-references": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignsByIdCrossReferences"];
        put: operations["putApiV1DesignsByIdCrossReferences"];
        post: operations["postApiV1DesignsByIdCrossReferences"];
        delete: operations["deleteApiV1DesignsByIdCrossReferences"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{id}/details": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignsByIdDetails"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{id}/ecos": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List the change orders whose branches belong to this design
         * @deprecated
         */
        get: operations["getApiV1DesignsByIdEcos"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{id}/graph": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get the scope graph for a design
         * @description Returns the design as a graph node, its parent program above it, and the top-level items it contains below it. Filter contained items with itemTypes (comma-separated); nested items are expanded per-node via the item graph endpoint.
         */
        get: operations["getApiV1DesignsByIdGraph"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{id}/history/graph": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignsByIdHistoryGraph"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{id}/items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignsByIdItems"];
        put?: never;
        post: operations["postApiV1DesignsByIdItems"];
        delete: operations["deleteApiV1DesignsByIdItems"];
        options?: never;
        head?: never;
        patch: operations["patchApiV1DesignsByIdItems"];
        trace?: never;
    };
    "/api/v1/designs/{id}/members": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignsByIdMembers"];
        put?: never;
        post: operations["postApiV1DesignsByIdMembers"];
        delete: operations["deleteApiV1DesignsByIdMembers"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{id}/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignsByIdStatus"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{id}/structure": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignsByIdStructure"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/designs/{id}/tags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DesignsByIdTags"];
        put?: never;
        post: operations["postApiV1DesignsByIdTags"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/documents/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1DocumentsById"];
        put: operations["putApiV1DocumentsById"];
        post?: never;
        delete: operations["deleteApiV1DocumentsById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enterprise-search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1EnterpriseSearch"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/enterprise-search/results": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Search all item types with paging, sorting and filters
         * @description Flat, paged search across every item type the user may read, scoped to designs in their programs plus library designs. Sortable and filterable on base item columns; `program` and `design` column filters take ids. Rows carry the full base item record plus design and program identity.
         */
        get: operations["getApiV1EnterpriseSearchResults"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List domain events (newest first)
         * @description The append-only log of committed business facts. Filter by type; page backward with beforeSeq.
         */
        get: operations["getApiV1Events"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/events/consumers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List event consumers, their cursors and lag
         * @description Durable cursor rows, with each consumer's lag behind the head of the log.
         *
         *     `registeredHere` says whether *this* process registers the consumer, and **false is a normal reading rather than a fault**: each process runs only its own consumers, and the RabbitMQ relay and the webhook dispatcher run in the jobs worker alone. What actually says "no poller is running anywhere" is lag that grows while `updatedAt` stays stale.
         */
        get: operations["getApiV1EventsConsumers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/events/consumers/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Forget an event consumer's cursor
         * @description Deletes the cursor row. **This abandons that consumer's backlog permanently** — exactly as skip does, but for all of it rather than one event. A consumer re-registered afterwards restarts at whatever its `startAt` declares, so anything declaring 'head' treats everything currently in the log as delivered.
         *
         *     It exists because neither resume nor skip removes a cursor, and a cursor nobody owns pins the retention horizon forever — so without this the only fix for an ERP consumer on an instance that dropped the package, or a webhook dispatcher on one that abandoned webhooks, is manual SQL.
         */
        delete: operations["deleteApiV1EventsConsumersById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/events/consumers/{id}/resume": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Resume a parked or backing-off event consumer
         * @description Clears the failure count, backoff and parked flag of the consumer so the next poll runs it again from the same cursor. Use once the cause of the failures is fixed. Refused with 409 for a consumer retention abandoned, whose backlog may already be pruned: forget its cursor instead.
         */
        post: operations["postApiV1EventsConsumersByIdResume"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/events/consumers/{id}/skip": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Skip the event a consumer keeps failing on
         * @description Advances the cursor of the consumer past its last failed event and clears its failure state. Deliberate and logged: that event is never delivered to this consumer. Refused when no failure is on record, and with 409 for a consumer retention abandoned.
         */
        post: operations["postApiV1EventsConsumersByIdSkip"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/events/types": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List registered domain event types */
        get: operations["getApiV1EventsTypes"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/extensions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List registered extensions
         * @description Every extension this process can run, with the operation or event type it attaches to, its phase, its declarative filter and whether it runs here — switched off by an operator, or by its own declaration, when not. Optionally filtered to one subject.
         */
        get: operations["getApiV1Extensions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1Files"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/batch-checkin": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1FilesBatchCheckin"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/batch-checkout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1FilesBatchCheckout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["deleteApiV1FilesByFileId"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/annotations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List a file's markup */
        get: operations["getApiV1FilesByFileIdAnnotations"];
        put?: never;
        /**
         * Add markup to a file
         * @description Requires the owning item to be checked out to the caller. Responds 409 when it is not, or is checked out by somebody else.
         */
        post: operations["postApiV1FilesByFileIdAnnotations"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/annotations/{annotationId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Remove markup */
        delete: operations["deleteApiV1FilesByFileIdAnnotationsByAnnotationId"];
        options?: never;
        head?: never;
        /** Revise markup (author only) */
        patch: operations["patchApiV1FilesByFileIdAnnotationsByAnnotationId"];
        trace?: never;
    };
    "/api/v1/files/{fileId}/applicability": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Set a file's product-configuration applicability
         * @description The file remains owned and revisioned by its Part. Null makes it common to every execution; otherwise it is effective when any condition matches the Part selections.
         */
        patch: operations["patchApiV1FilesByFileIdApplicability"];
        trace?: never;
    };
    "/api/v1/files/{fileId}/cad-nodes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List an assembly model's selectable parts
         * @description Each glTF node in the model, resolved to a PLM part by matching the CAD's own name against the assembly's BOM, with any recorded corrections applied. Empty for a model with no part structure.
         */
        get: operations["getApiV1FilesByFileIdCadNodes"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/cad-nodes/link": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Bind a model part to a PLM part
         * @description A null `partItemId` records that the node is deliberately not a BOM part, which suppresses the automatic match. To hand the node back to matching, reset it instead.
         */
        put: operations["putApiV1FilesByFileIdCadNodesLink"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/cad-nodes/reset": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Drop a node's recorded part, restoring the automatic match */
        post: operations["postApiV1FilesByFileIdCadNodesReset"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/category": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Set or clear a file's category
         * @description Categories are guessed from the filename at upload. Send a category to record a person's answer instead — it is marked manual and nothing re-detects over it, including a new version uploaded on check-in. Send null to clear the override and fall back to auto-detection.
         */
        patch: operations["patchApiV1FilesByFileIdCategory"];
        trace?: never;
    };
    "/api/v1/files/{fileId}/checkin": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Check in a file, with or without a new version
         * @description With no body, releases your checkout. As `multipart/form-data` with a `file` part, stores it as the next version and releases the checkout.
         */
        post: operations["postApiV1FilesByFileIdCheckin"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/checkout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1FilesByFileIdCheckout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/content": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Stream a file inline for in-app preview
         * @description Serves the file for rendering in the embedded viewer. Only formats Cascadia can display are served (PDF, raster images, SVG, plain text) and only up to the preview size ceiling for that format; anything else must be downloaded. Logs a `view` action rather than a `download`.
         */
        get: operations["getApiV1FilesByFileIdContent"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/convert": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Queue a CAD file for mesh conversion
         * @description STEP (.step/.stp) and IGES (.iges/.igs) only. Returns 202 with the id of a background job — poll GET /api/v1/jobs/:id for its result; the requested meshes (GLB and/or STL) appear as new files on the target item when it completes. The body is optional: an absent or unparseable one runs on the defaults below.
         */
        post: operations["postApiV1FilesByFileIdConvert"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/download": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1FilesByFileIdDownload"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/force-unlock": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Release a file checkout lock held by another user
         * @description Requires update permission for the file's owning item type, plus system:manage when the lock belongs to someone else. Releasing a lock you hold yourself is an ordinary check-in and needs no override.
         */
        post: operations["postApiV1FilesByFileIdForceUnlock"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/lock-status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1FilesByFileIdLockStatus"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/metadata": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1FilesByFileIdMetadata"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/structure": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Read a file version's CAD structure snapshot
         * @description One snapshot describes one file version: its own BOM rows and direct references, with no nested snapshots. Returns `snapshot: null` when the connector has not sent one yet. `resolve=true` resolves references to exact item and file versions (ambiguous path-only references stay unresolved). A path-only reference matches the file on the item version current in this file's context; a reference to a file the caller may not read is reported as `file-not-found`.
         */
        get: operations["getApiV1FilesByFileIdStructure"];
        /**
         * Replace a file version's CAD structure snapshot
         * @description Atomic replace (one row per native-file version). Follows check-in rules: a released file, locked branch, another user’s checkout or a superseded version refuses the write. Reference `fileId`s must name a known, undeleted file version the caller may read, visible on main, branchless, or on the same branch as this file; any version and any item are allowed.
         */
        put: operations["putApiV1FilesByFileIdStructure"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/thumbnail": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1FilesByFileIdThumbnail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/versions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1FilesByFileIdVersions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/versions/{version}/download": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1FilesByFileIdVersionsByVersionDownload"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/files/{fileId}/watermark": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Queue a watermark stamp for a PDF attachment */
        post: operations["postApiV1FilesByFileIdWatermark"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1Health"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/import/documents": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Import documents from a sheet
         * @description Queues the import as a background job and answers 202 with its id. Poll `GET /api/v1/jobs/{id}` (also given in the `Location` header) for its status and progress; once it completes, the job's `result` is the import's row-by-row outcome (`ImportResult`). There is no row limit. Runs on the jobs worker: answers 503 when the job queue cannot be reached.
         */
        post: operations["postApiV1ImportDocuments"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/import/issues": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Import issues from a sheet
         * @description Queues the import as a background job and answers 202 with its id. Poll `GET /api/v1/jobs/{id}` (also given in the `Location` header) for its status and progress; once it completes, the job's `result` is the import's row-by-row outcome (`ImportResult`). There is no row limit. Runs on the jobs worker: answers 503 when the job queue cannot be reached.
         */
        post: operations["postApiV1ImportIssues"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/import/parts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Import parts and their BOM from a sheet
         * @description Queues the import as a background job and answers 202 with its id. Poll `GET /api/v1/jobs/{id}` (also given in the `Location` header) for its status and progress; once it completes, the job's `result` is the import's row-by-row outcome (`BomImportResult`). There is no row limit. Runs on the jobs worker: answers 503 when the job queue cannot be reached.
         */
        post: operations["postApiV1ImportParts"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/import/requirements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Import requirements and their hierarchy from a sheet
         * @description Queues the import as a background job and answers 202 with its id. Poll `GET /api/v1/jobs/{id}` (also given in the `Location` header) for its status and progress; once it completes, the job's `result` is the import's row-by-row outcome (`ImportRequirementsResult`). There is no row limit. Runs on the jobs worker: answers 503 when the job queue cannot be reached.
         */
        post: operations["postApiV1ImportRequirements"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/import/templates/documents": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ImportTemplatesDocuments"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/import/templates/issues": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ImportTemplatesIssues"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/import/templates/parts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ImportTemplatesParts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/import/templates/requirements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ImportTemplatesRequirements"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/interfaces/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1InterfacesById"];
        put: operations["putApiV1InterfacesById"];
        post?: never;
        delete: operations["deleteApiV1InterfacesById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/issues/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1IssuesById"];
        put: operations["putApiV1IssuesById"];
        post?: never;
        delete: operations["deleteApiV1IssuesById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List items
         * @description Lists one design’s items at a version context (`designId`, with `branch`, `commit` or `tag`), or, without `designId`, searches one item type across the designs the caller can read (narrowed by `programId`). `includeFileSummary=true` adds `fileSummary`, keyed by item id: how many files each listed item has, by category and by extension — counted exactly as `GET /api/v1/items/{itemId}/files` would list them in the same version context, so a file uploaded on an open change-order branch is counted on that branch and nowhere else.
         */
        get: operations["getApiV1Items"];
        put?: never;
        /**
         * Create an item of any type
         * @description The body is the item type’s own schema plus an envelope of `branchId` and `commitMessage`; `itemType` selects which. Permission is checked against the resource that type maps to (`parts:create` for a Part, and so on).
         *
         *     The server-assigned fields — `id`, `masterId`, `isCurrent`, `createdAt`/`createdBy`, `modifiedAt`/`modifiedBy`, `lockedBy`/`lockedAt` — are absent from the schema below because sending them has no effect. A blank `itemNumber` is auto-generated, and an omitted `revision` is assigned from the type’s lifecycle — send one only to carry a source system’s.
         *
         *     `ChangeOrder` is not creatable here — an ECO is defined by the designs it affects, so it goes through `POST /api/v1/change-orders`. A `WorkInstruction` must name its `outputPartId` and takes that part’s design; any `designId` sent with it must agree.
         */
        post: operations["postApiV1Items"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/batch-checkin": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ItemsBatchCheckin"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/batch-checkout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ItemsBatchCheckout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/batch-create": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create many items in one request
         * @description Queues the batch as a background job and answers 202 with its id. Poll `GET /api/v1/jobs/{id}` (also given in the `Location` header); once it completes, the job's `result` is `{ created, errors }` — every created item, and every row that failed with the reason. There is no size limit. The whole batch is authorized before it is queued: the create permission for each item type in it, access to every design and branch it names, and `system:manage` for `bypassBranchProtection`. Runs on the jobs worker: answers 503 when the job queue cannot be reached.
         */
        post: operations["postApiV1ItemsBatchCreate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/batch-delete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ItemsBatchDelete"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/batch-update": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ItemsBatchUpdate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/by-filename/{filename}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByFilenameByFilename"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/enrich": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Suggest item fields from a web link and/or images
         * @description Send a `url`, up to four base64 `images` (PNG, JPEG, GIF or WebP, 4 MB each), or both. A link may point at a page or directly at an image. Answers `{ aiEnabled: false }` with the link echoed back when no AI provider is connected.
         */
        post: operations["postApiV1ItemsEnrich"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/enrich-from-url": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Suggest item fields from a web link and/or images
         * @deprecated
         * @description Send a `url`, up to four base64 `images` (PNG, JPEG, GIF or WebP, 4 MB each), or both. A link may point at a page or directly at an image. Answers `{ aiEnabled: false }` with the link echoed back when no AI provider is connected.
         */
        post: operations["postApiV1ItemsEnrichFromUrl"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Search items by free text or by item type
         * @description Pass `q` for a ranked text search across item number and name, or `itemType` for a by-type search that also returns a `total`. `limit` is uncapped but must be a positive integer.
         */
        get: operations["getApiV1ItemsSearch"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsById"];
        /**
         * Update an item
         * @description The body is validated against the update schema of the stored item’s own type — resolved at request time, so no single static schema can be documented here. Type-invalid values are rejected with 400 and `fieldErrors`, and so are fields outside the type’s schema — except the keys an item read returns (`id`, `revision`, `createdAt` and the other server-managed columns), which may be echoed back and are ignored. See the per-type `*UpdateSchema` shapes in the type-specific routes. All schemas accept `commitMessage` for branch saves.
         */
        put: operations["putApiV1ItemsById"];
        post?: never;
        delete: operations["deleteApiV1ItemsById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/at-context": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByIdAtContext"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/available-contexts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByIdAvailableContexts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/cancel-checkout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ItemsByIdCancelCheckout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/checkin": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ItemsByIdCheckin"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/checkout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByIdCheckout"];
        put?: never;
        post: operations["postApiV1ItemsByIdCheckout"];
        delete: operations["deleteApiV1ItemsByIdCheckout"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/edit-context": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByIdEditContext"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/graph": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByIdGraph"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/history": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByIdHistory"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/impact-analysis": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ItemsByIdImpactAnalysis"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/lock": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ItemsByIdLock"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/lock-status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByIdLockStatus"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/move-design": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ItemsByIdMoveDesign"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/relationships": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByIdRelationships"];
        put?: never;
        /**
         * Add a relationship from this item
         * @description The path item is the edge source. Source, target, relationship type, option condition and target execution identify the edge, so re-adding that same edge fails rather than duplicating it.
         */
        post: operations["postApiV1ItemsByIdRelationships"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/satisfied-requirements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByIdSatisfiedRequirements"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/sync-properties": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ItemsByIdSyncProperties"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/thumbnail": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByIdThumbnail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/transition": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ItemsByIdTransition"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/transitions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByIdTransitions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/unlock": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ItemsByIdUnlock"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{id}/where-used": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByIdWhereUsed"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{itemId}/cad-files": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByItemIdCadFiles"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{itemId}/files": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByItemIdFiles"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{itemId}/files/primary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByItemIdFilesPrimary"];
        /**
         * Designate an item's primary 3D model
         * @description The primary model is the one the 3D viewer opens by default. Designates an already-uploaded file — upload with POST /api/v1/items/:itemId/files/upload first.
         */
        put: operations["putApiV1ItemsByItemIdFilesPrimary"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{itemId}/files/thumbnail": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ItemsByItemIdFilesThumbnail"];
        /**
         * Designate an uploaded image as the item's thumbnail
         * @description Overrides the thumbnail generated from the CAD model. DELETE the same path to revert to the generated one.
         */
        put: operations["putApiV1ItemsByItemIdFilesThumbnail"];
        post?: never;
        delete: operations["deleteApiV1ItemsByItemIdFilesThumbnail"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{itemId}/files/upload": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Upload one or more files to an item
         * @description `multipart/form-data`. Every part carrying a file is uploaded; the part name is free, and the client uses `file0`, `file1`, and so on. Optional parts hang off each file part by name: `<name>_description`, `<name>_isThumbnail` (the string `true`), `<name>_applicability` (JSON; omitted means common to every execution), and `<name>_derivativeSourceFileId` (the file this one was derived from — a STEP exported from the drawing, say — recorded with that file's version). A single `branchId` part applies to the whole request. Uploading a STEP or IGES file does not convert it — call POST /api/v1/files/:fileId/convert with the returned id.
         */
        post: operations["postApiV1ItemsByItemIdFilesUpload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/items/{itemId}/model-versions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List an item's versions with their viewable 3D models
         * @description Enumerates the released version, active branch working versions, and historical revisions of the item's master, each resolved to every viewable CAD model that version context offers — from the version row itself and from the Documents it links as CAD Docs. `files` is ordered so the first entry is the model that context displays by default, which `file` repeats. Powers the 3D comparison overlay on the part detail page.
         */
        get: operations["getApiV1ItemsByItemIdModelVersions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/jobs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1JobsById"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lifecycles": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List lifecycle definitions */
        get: operations["getApiV1Lifecycles"];
        put?: never;
        /** Create a lifecycle definition */
        post: operations["postApiV1Lifecycles"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lifecycles/by-item-type/{itemType}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1LifecyclesByItemTypeByItemType"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lifecycles/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a lifecycle definition */
        get: operations["getApiV1LifecyclesById"];
        /** Update a lifecycle definition */
        put: operations["putApiV1LifecyclesById"];
        post?: never;
        /** Delete a lifecycle definition */
        delete: operations["deleteApiV1LifecyclesById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lifecycles/{id}/approvers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the approvers of every state of a definition */
        get: operations["getApiV1LifecyclesByIdApprovers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lifecycles/{id}/states/{stateId}/approvers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the approvers of a state */
        get: operations["getApiV1LifecyclesByIdStatesByStateIdApprovers"];
        /** Replace the approvers of a state */
        put: operations["putApiV1LifecyclesByIdStatesByStateIdApprovers"];
        /** Add an approver to a state */
        post: operations["postApiV1LifecyclesByIdStatesByStateIdApprovers"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/lifecycles/{id}/states/{stateId}/approvers/{approverId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Remove a state approver */
        delete: operations["deleteApiV1LifecyclesByIdStatesByStateIdApproversByApproverId"];
        options?: never;
        head?: never;
        /** Update a state approver */
        patch: operations["patchApiV1LifecyclesByIdStatesByStateIdApproversByApproverId"];
        trace?: never;
    };
    "/api/v1/lifecycles/{id}/validate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Validate a lifecycle definition */
        post: operations["postApiV1LifecyclesByIdValidate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/manufacturer-parts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Search manufacturer parts */
        get: operations["getApiV1ManufacturerParts"];
        put?: never;
        /** Create a manufacturer part */
        post: operations["postApiV1ManufacturerParts"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/manufacturer-parts/mappings/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Remove a manufacturer part from a part AML */
        delete: operations["deleteApiV1ManufacturerPartsMappingsById"];
        options?: never;
        head?: never;
        /** Update an AML mapping (qualification status, preferred) */
        patch: operations["patchApiV1ManufacturerPartsMappingsById"];
        trace?: never;
    };
    "/api/v1/manufacturer-parts/part/{masterId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the AML for a part (by master id) */
        get: operations["getApiV1ManufacturerPartsPartByMasterId"];
        put?: never;
        /** Attach a manufacturer part to a part AML */
        post: operations["postApiV1ManufacturerPartsPartByMasterId"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/manufacturer-parts/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a manufacturer part */
        get: operations["getApiV1ManufacturerPartsById"];
        /** Update a manufacturer part */
        put: operations["putApiV1ManufacturerPartsById"];
        post?: never;
        /** Delete a manufacturer part (cascades AML mappings) */
        delete: operations["deleteApiV1ManufacturerPartsById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/mbom": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1Mbom"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/mbom/{designId}/upstream-changes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1MbomByDesignIdUpstreamChanges"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/mbom/{designId}/upstream-changes/{id}/review": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1MbomByDesignIdUpstreamChangesByIdReview"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a part by ID */
        get: operations["getApiV1PartsById"];
        /** Update a part */
        put: operations["putApiV1PartsById"];
        post?: never;
        /** Delete a part */
        delete: operations["deleteApiV1PartsById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{id}/generate-cad": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1PartsByIdGenerateCad"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{id}/generate-cad/assess": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1PartsByIdGenerateCadAssess"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{id}/generate-cad/convert": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1PartsByIdGenerateCadConvert"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{id}/resolvable-attributes": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1PartsByIdResolvableAttributes"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{id}/validate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1PartsByIdValidate"];
        delete: operations["deleteApiV1PartsByIdValidate"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{id}/validating-tests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1PartsByIdValidatingTests"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{id}/variants/lint": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Check a part's variant data for inconsistencies */
        get: operations["getApiV1PartsByIdVariantsLint"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{id}/variants/resolve": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Resolve a configuration to a 100 % BOM
         * @description Keeps the fixed lines and the lines whose option condition the selections satisfy, recursively. Pass `makeCode` to use a named make's selections.
         */
        post: operations["postApiV1PartsByIdVariantsResolve"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{id}/variants/validate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Validate option selections against a configurable part */
        post: operations["postApiV1PartsByIdVariantsValidate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/parts/{id}/work-instructions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1PartsByIdWorkInstructions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/physical-parts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Search physical parts (units and lots) */
        get: operations["getApiV1PhysicalParts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/physical-parts/recall": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Recall query: end items reachable from matching serials/lots */
        get: operations["getApiV1PhysicalPartsRecall"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/physical-parts/register": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Register a physical instance (find-or-create by part + serial/lot) */
        post: operations["postApiV1PhysicalPartsRegister"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/physical-parts/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a physical part */
        get: operations["getApiV1PhysicalPartsById"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Update a physical part (state, notes, source, ERP ref) */
        patch: operations["patchApiV1PhysicalPartsById"];
        trace?: never;
    };
    "/api/v1/physical-parts/{id}/as-built-comparison": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** As-designed (BOM at the as-built part version) vs as-built (producing WO consumption) for a unit */
        get: operations["getApiV1PhysicalPartsByIdAsBuiltComparison"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/physical-parts/{id}/evidence": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1PhysicalPartsByIdEvidence"];
        put?: never;
        /** Assert that this instance's documents evidence a requirement */
        post: operations["postApiV1PhysicalPartsByIdEvidence"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/physical-parts/{id}/evidence/{edgeId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["deleteApiV1PhysicalPartsByIdEvidenceByEdgeId"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/physical-parts/{id}/genealogy": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Derived genealogy (composition + where-used) for a unit/lot */
        get: operations["getApiV1PhysicalPartsByIdGenealogy"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/programs": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1Programs"];
        put?: never;
        /**
         * Create a program
         * @description Programs are the permission boundary: the creator is not made a member, so add members with POST /api/v1/programs/:id/members. `code` is unique system-wide. A `settings.branchProtectionScope` other than `design` also requires `system:manage`, as does changing it later through PUT.
         */
        post: operations["postApiV1Programs"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/programs/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ProgramsById"];
        put: operations["putApiV1ProgramsById"];
        post?: never;
        delete: operations["deleteApiV1ProgramsById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/programs/{id}/graph": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get the scope graph for a program
         * @description Returns the program as a graph node with its designs below it, plus aggregated per-item-type counts across those designs for the graph view type filter.
         */
        get: operations["getApiV1ProgramsByIdGraph"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/programs/{id}/history/graph": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ProgramsByIdHistoryGraph"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/programs/{id}/members": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ProgramsByIdMembers"];
        put?: never;
        post: operations["postApiV1ProgramsByIdMembers"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/programs/{id}/members/{userId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["putApiV1ProgramsByIdMembersByUserId"];
        post?: never;
        delete: operations["deleteApiV1ProgramsByIdMembersByUserId"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/programs/{id}/requirements-rollup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Requirements coverage across a program
         * @description Every design of the program at its released view: how many requirements each holds and how many are allocated, satisfied, verified or carry a suspect claim, with the open gaps across the program, most important first. The figures are the totals of each design's requirements traceability matrix (GET /api/v1/designs/{id}/rtm).
         */
        get: operations["getApiV1ProgramsByIdRequirementsRollup"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/relationships": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1Relationships"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/relationships/affirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Affirm several trace links
         * @description The bulk form of `POST /relationships/{relationshipId}/affirm`: records that each named claim still holds for the versions its ends currently name. Each id is charged on its own — `update` on the source item’s type, plus access to both ends — and reported on its own, so one link the caller may not affirm does not refuse the rest. At most 500 ids per call.
         */
        post: operations["postApiV1RelationshipsAffirm"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/relationships/batch-create": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create relationships in bulk
         * @description Up to 500 edges in one request — this is how a BOM is loaded. A line naming the same source, target, relationship type, option condition and target execution twice rejects the whole request with 400: the caller has to merge those lines and sum their quantities. Otherwise nothing is written until the batch is known to be insertable, and the status reports the outcome: 201 when every line was created, 207 when some lines were created and others rejected, 400 when none were.
         */
        post: operations["postApiV1RelationshipsBatchCreate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/relationships/{relationshipId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["putApiV1RelationshipsByRelationshipId"];
        post?: never;
        delete: operations["deleteApiV1RelationshipsByRelationshipId"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/relationships/{relationshipId}/affirm": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Affirm a trace link
         * @description Records that a traceability claim (`SATISFIES`, `ALLOCATED_TO`, `VERIFIED_BY`, `VALIDATES`) still holds for the versions its ends currently name, which clears its suspect flag. Affirming is a review record, not an edit of the link, so it needs no checkout; it charges `update` on the source item’s own type.
         */
        post: operations["postApiV1RelationshipsByRelationshipIdAffirm"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1Reports"];
        put?: never;
        post: operations["postApiV1Reports"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ReportsById"];
        put: operations["putApiV1ReportsById"];
        post?: never;
        delete: operations["deleteApiV1ReportsById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/{id}/execute": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ReportsByIdExecute"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/reports/{id}/export": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1ReportsByIdExport"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/requirements/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1RequirementsById"];
        put: operations["putApiV1RequirementsById"];
        post?: never;
        delete: operations["deleteApiV1RequirementsById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/requirements/{id}/allocate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the items a requirement is allocated to */
        get: operations["getApiV1RequirementsByIdAllocate"];
        put?: never;
        /**
         * Allocate a requirement to design items
         * @description Creates ALLOCATED_TO links from the requirement to each item, closing the unallocated_requirement gap. Pass branchId to write them inside an ECO; without it the write lands on the rows named and is refused once the design has released items.
         */
        post: operations["postApiV1RequirementsByIdAllocate"];
        /** Remove a requirement allocation */
        delete: operations["deleteApiV1RequirementsByIdAllocate"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/requirements/{id}/derive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1RequirementsByIdDerive"];
        put?: never;
        /** Derive a child requirement from a requirement */
        post: operations["postApiV1RequirementsByIdDerive"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/requirements/{id}/parent": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1RequirementsByIdParent"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/requirements/{id}/satisfy": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1RequirementsByIdSatisfy"];
        put?: never;
        post: operations["postApiV1RequirementsByIdSatisfy"];
        delete: operations["deleteApiV1RequirementsByIdSatisfy"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/requirements/{id}/verify": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1RequirementsByIdVerify"];
        delete: operations["deleteApiV1RequirementsByIdVerify"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/requirements/{id}/verifying-tests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1RequirementsByIdVerifyingTests"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/requirements/{id}/waive": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Waive a requirement's verification
         * @description A requirement's verification status is derived from the latest execution of every test case that verifies it. A waiver is the one manual exception: it records who waived verification, when and why, the status reads `Waived` until the waiver is cleared, and the rollup leaves the row alone meanwhile. A review record, not a design edit, so it needs no checkout or change order.
         */
        post: operations["postApiV1RequirementsByIdWaive"];
        /**
         * Clear a requirement's verification waiver
         * @description The derived status takes over again, recomputed from the verifying tests' executions.
         */
        delete: operations["deleteApiV1RequirementsByIdWaive"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/roles": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1Roles"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/setup/complete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1SetupComplete"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/setup/progress": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1SetupProgress"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/setup/seed-catalog": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1SetupSeedCatalog"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/setup/skip": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1SetupSkip"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/setup/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1SetupStatus"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/software/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a software item by ID */
        get: operations["getApiV1SoftwareById"];
        /** Update a software item */
        put: operations["putApiV1SoftwareById"];
        post?: never;
        /** Delete a software item */
        delete: operations["deleteApiV1SoftwareById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/software/{id}/blob/{hash}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get source blob content by hash */
        get: operations["getApiV1SoftwareByIdBlobByHash"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/software/{id}/commit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Commit the draft source tree */
        post: operations["postApiV1SoftwareByIdCommit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/software/{id}/diff": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Diff source trees between two software item versions */
        get: operations["getApiV1SoftwareByIdDiff"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/software/{id}/draft/discard": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Discard the draft source tree */
        post: operations["postApiV1SoftwareByIdDraftDiscard"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/software/{id}/file": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a source file from a software item */
        get: operations["getApiV1SoftwareByIdFile"];
        /** Save a source file to the draft tree */
        put: operations["putApiV1SoftwareByIdFile"];
        post?: never;
        /** Delete a source file from the draft tree */
        delete: operations["deleteApiV1SoftwareByIdFile"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/software/{id}/file/rename": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Rename a source file in the draft tree */
        post: operations["postApiV1SoftwareByIdFileRename"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/software/{id}/files": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Import source files into a software item */
        post: operations["postApiV1SoftwareByIdFiles"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/software/{id}/tree": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get the source tree of a software item */
        get: operations["getApiV1SoftwareByIdTree"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/software/{id}/versions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List all versions of a software item */
        get: operations["getApiV1SoftwareByIdVersions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sysml/projects": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1SysmlProjects"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sysml/projects/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1SysmlProjectsById"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sysml/projects/{id}/branches/{bid}/elements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1SysmlProjectsByIdBranchesByBidElements"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sysml/projects/{id}/commits": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1SysmlProjectsByIdCommits"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/sysml/projects/{id}/commits/{cid}/elements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1SysmlProjectsByIdCommitsByCidElements"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/system-elements/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1SystemElementsById"];
        put: operations["putApiV1SystemElementsById"];
        post?: never;
        delete: operations["deleteApiV1SystemElementsById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/system-elements/{id}/allocated-requirements": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List the requirements allocated to a system element
         * @description The incoming ALLOCATED_TO links, inherited from the rows this element succeeded. Allocation is written from the requirement (POST /requirements/{id}/allocate).
         */
        get: operations["getApiV1SystemElementsByIdAllocatedRequirements"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/system-elements/{id}/children": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the elements a system element decomposes into */
        get: operations["getApiV1SystemElementsByIdChildren"];
        put?: never;
        /**
         * Place system elements under this one
         * @description Creates DECOMPOSES links from this element to each child. Both ends must be system elements of one design, and a link that would close a loop is refused. Pass branchId to write inside an ECO; without it the write lands on the rows named and is refused once the design has released items.
         */
        post: operations["postApiV1SystemElementsByIdChildren"];
        /** Remove a system element from under this one */
        delete: operations["deleteApiV1SystemElementsByIdChildren"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/system-elements/{id}/parent": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The system element this one sits under, if any */
        get: operations["getApiV1SystemElementsByIdParent"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/system-elements/{id}/ports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Add a port to a system element
         * @description A port is a named connection point on the element that interfaces attach to. Its id is assigned here and never changes, so attachments survive a rename and a revision. Port names are unique within an element. Pass branchId to write inside an ECO.
         */
        post: operations["postApiV1SystemElementsByIdPorts"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/system-elements/{id}/ports/{portId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** Rename a port or change its direction */
        put: operations["putApiV1SystemElementsByIdPortsByPortId"];
        post?: never;
        /**
         * Remove a port from a system element
         * @description An interface still attached to the port is left alone and reads as attached to a missing port until it is re-attached or detached. Pass branchId as a query parameter to write inside an ECO.
         */
        delete: operations["deleteApiV1SystemElementsByIdPortsByPortId"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/system-elements/{id}/realized-by": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the items that realize a system element */
        get: operations["getApiV1SystemElementsByIdRealizedBy"];
        put?: never;
        /**
         * Record the items that realize a system element
         * @description Creates REALIZED_BY links from the element to each item — a part or software item. The link is a trace claim: it reads suspect once either end revises until it is affirmed again. Pass branchId to write inside an ECO.
         */
        post: operations["postApiV1SystemElementsByIdRealizedBy"];
        /** Remove a realization of a system element */
        delete: operations["deleteApiV1SystemElementsByIdRealizedBy"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tags/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1TagsById"];
        put?: never;
        post?: never;
        delete: operations["deleteApiV1TagsById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tasks/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1TasksById"];
        put: operations["putApiV1TasksById"];
        post?: never;
        delete: operations["deleteApiV1TasksById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/test-cases/{id}/execute": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Record a test case execution */
        post: operations["postApiV1TestCasesByIdExecute"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/test-cases/{id}/executions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List execution history for a test case */
        get: operations["getApiV1TestCasesByIdExecutions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/test-plans/{id}/test-cases": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the test cases belonging to a test plan */
        get: operations["getApiV1TestPlansByIdTestCases"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/thread/{itemId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get the digital thread graph for an item */
        get: operations["getApiV1ThreadByItemId"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/thread/{itemId}/compare": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Compare threads at two version contexts */
        post: operations["postApiV1ThreadByItemIdCompare"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/thread/{itemId}/comparison-targets": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ThreadByItemIdComparisonTargets"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/tools/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1ToolsById"];
        put: operations["putApiV1ToolsById"];
        post?: never;
        delete: operations["deleteApiV1ToolsById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/users": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1Users"];
        put?: never;
        post: operations["postApiV1Users"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/users/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1UsersById"];
        put: operations["putApiV1UsersById"];
        post?: never;
        delete: operations["deleteApiV1UsersById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/users/{id}/activate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1UsersByIdActivate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/users/{id}/password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["putApiV1UsersByIdPassword"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/users/{id}/reset-password": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1UsersByIdResetPassword"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/users/{id}/roles": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1UsersByIdRoles"];
        put: operations["putApiV1UsersByIdRoles"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/webhooks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List webhook subscriptions
         * @description Soft-deleted subscriptions are omitted. Neither the encrypted secret nor anything derived from it beyond a short display prefix is ever returned.
         */
        get: operations["getApiV1Webhooks"];
        put?: never;
        /**
         * Create a webhook subscription
         * @description The signing secret is returned **once**, in this response, exactly as an API key is. It is stored encrypted and cannot be read back afterwards; a lost secret is rotated, not recovered.
         *
         *     The subscription starts at the current head of the event log, so creating one on an instance with a long history delivers nothing retrospectively.
         */
        post: operations["postApiV1Webhooks"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/webhooks/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a webhook subscription */
        get: operations["getApiV1WebhooksById"];
        put?: never;
        post?: never;
        /**
         * Delete a webhook subscription
         * @description A **soft** delete, and deliberately so: a hard delete racing the dispatcher's fan-out insert fails the foreign key check and throws inside the one component that must never take a per-subscription fault. The row stops matching immediately and its delivery history stays readable until retention prunes it.
         *
         *     Deliveries still pending are **expired** in the same transaction, since nothing will ever send them. A delivery already in flight when the delete lands may still arrive.
         */
        delete: operations["deleteApiV1WebhooksById"];
        options?: never;
        head?: never;
        /**
         * Update a webhook subscription
         * @description The secret is not updatable here — rotate it instead, which is the only operation that returns a new one.
         */
        patch: operations["patchApiV1WebhooksById"];
        trace?: never;
    };
    "/api/v1/webhooks/{id}/deliveries": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * A subscription's delivery log
         * @description Newest first, ordered by seq **and id** — never by a timestamp alone: rows created in one transaction tie exactly, and paginating on a tying column repeats and skips rows.
         *
         *     Gated on `system:manage` like the rest of this router rather than something looser, because it carries response snippets from the receiver and is arguably more sensitive than the subscription list itself.
         */
        get: operations["getApiV1WebhooksByIdDeliveries"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/webhooks/{id}/disable": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Disable a webhook subscription
         * @description Stops delivery and stops matching new events. Pending deliveries stay pending rather than being discarded.
         */
        post: operations["postApiV1WebhooksByIdDisable"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/webhooks/{id}/enable": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Enable a webhook subscription
         * @description Clears both the operator flag and any automatic disable, and resets the failure counter so the breaker starts from zero.
         *
         *     Deliveries queued while it was off are sent if they are still within the maximum pending age and **expired** if not, so re-enabling a long-dead subscription does not flood its receiver with a week of backlog.
         */
        post: operations["postApiV1WebhooksByIdEnable"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/webhooks/{id}/rotate-secret": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Rotate a subscription's signing secret
         * @description Returns the new secret **once**, like creation. The old secret stops working immediately — there is no overlap window on this side. A receiver bridges a rotation by verifying against both of its own secrets until it has switched.
         */
        post: operations["postApiV1WebhooksByIdRotateSecret"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-instructions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1WorkInstructionsById"];
        put: operations["putApiV1WorkInstructionsById"];
        post?: never;
        delete: operations["deleteApiV1WorkInstructionsById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-instructions/{id}/alerts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1WorkInstructionsByIdAlerts"];
        put: operations["putApiV1WorkInstructionsByIdAlerts"];
        post: operations["postApiV1WorkInstructionsByIdAlerts"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-instructions/{id}/operations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1WorkInstructionsByIdOperations"];
        put: operations["putApiV1WorkInstructionsByIdOperations"];
        post: operations["postApiV1WorkInstructionsByIdOperations"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-instructions/{id}/operations/{operationId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["putApiV1WorkInstructionsByIdOperationsByOperationId"];
        post?: never;
        delete: operations["deleteApiV1WorkInstructionsByIdOperationsByOperationId"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-instructions/{id}/parts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1WorkInstructionsByIdParts"];
        put?: never;
        post: operations["postApiV1WorkInstructionsByIdParts"];
        delete: operations["deleteApiV1WorkInstructionsByIdParts"];
        options?: never;
        head?: never;
        patch: operations["patchApiV1WorkInstructionsByIdParts"];
        trace?: never;
    };
    "/api/v1/work-instructions/{id}/resolve-models": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Resolve the parts in this template's assembly steps to their current 3D models
         * @description For every part named by an assembly block in any step, the viewable CAD file the part currently shows (the one its own page defaults to), keyed by the part id the block stores. A part with no viewable model, a deleted part, or a part the caller may not read resolves to null. Fetch a model from `/api/v1/files/{fileId}/download`.
         */
        get: operations["getApiV1WorkInstructionsByIdResolveModels"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-instructions/{id}/resolve-parametric": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1WorkInstructionsByIdResolveParametric"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-instructions/{id}/steps": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1WorkInstructionsByIdSteps"];
        put: operations["putApiV1WorkInstructionsByIdSteps"];
        post: operations["postApiV1WorkInstructionsByIdSteps"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-instructions/{id}/steps/{stepId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1WorkInstructionsByIdStepsByStepId"];
        put: operations["putApiV1WorkInstructionsByIdStepsByStepId"];
        post?: never;
        delete: operations["deleteApiV1WorkInstructionsByIdStepsByStepId"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-instructions/{id}/usage": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Where this template is instantiated: traveler lines across work orders, with progress */
        get: operations["getApiV1WorkInstructionsByIdUsage"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1WorkOrders"];
        put?: never;
        post: operations["postApiV1WorkOrders"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1WorkOrdersById"];
        put: operations["putApiV1WorkOrdersById"];
        post?: never;
        delete: operations["deleteApiV1WorkOrdersById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/executions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1WorkOrdersByIdExecutions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/executions/{executionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1WorkOrdersByIdExecutionsByExecutionId"];
        put: operations["putApiV1WorkOrdersByIdExecutionsByExecutionId"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/executions/{executionId}/abandon": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Abandon an in-progress run (kept as an Incomplete record) */
        post: operations["postApiV1WorkOrdersByIdExecutionsByExecutionIdAbandon"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/executions/{executionId}/complete": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1WorkOrdersByIdExecutionsByExecutionIdComplete"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/executions/{executionId}/resubmit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1WorkOrdersByIdExecutionsByExecutionIdResubmit"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/executions/{executionId}/sign-off": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1WorkOrdersByIdExecutionsByExecutionIdSignOff"];
        put?: never;
        post: operations["postApiV1WorkOrdersByIdExecutionsByExecutionIdSignOff"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/instructions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the traveler: instruction instances with derived status and progress */
        get: operations["getApiV1WorkOrdersByIdInstructions"];
        /** Reorder traveler lines */
        put: operations["putApiV1WorkOrdersByIdInstructions"];
        /** Add a traveler line: instantiate a work instruction template (frozen snapshot) */
        post: operations["postApiV1WorkOrdersByIdInstructions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/instructions/populate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Populate the traveler from templates attached to the order's part and its BOM tree
         * @description Instructions the caller cannot open are left out. `hasRestricted` says that some are still missing, never how many or which.
         */
        post: operations["postApiV1WorkOrdersByIdInstructionsPopulate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/instructions/{instructionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1WorkOrdersByIdInstructionsByInstructionId"];
        put?: never;
        post?: never;
        delete: operations["deleteApiV1WorkOrdersByIdInstructionsByInstructionId"];
        options?: never;
        head?: never;
        /** Update how many completed runs a traveler line needs */
        patch: operations["patchApiV1WorkOrdersByIdInstructionsByInstructionId"];
        trace?: never;
    };
    "/api/v1/work-orders/{id}/instructions/{instructionId}/executions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1WorkOrdersByIdInstructionsByInstructionIdExecutions"];
        put?: never;
        /** Start (or resume) a run of a traveler line; auto-starts a Not Started order */
        post: operations["postApiV1WorkOrdersByIdInstructionsByInstructionIdExecutions"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/instructions/{instructionId}/refresh": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Re-freeze a traveler line from its template (only while unexecuted) */
        post: operations["postApiV1WorkOrdersByIdInstructionsByInstructionIdRefresh"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/instructions/{instructionId}/resolve-models": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Resolve the parts in the snapshot's assembly steps to their current 3D models
         * @description The traveler counterpart of the template's resolve-models: the frozen snapshot names the parts, and each resolves to the model it shows now. A part with no viewable model, a deleted part, or a part the caller may not read resolves to null.
         */
        get: operations["getApiV1WorkOrdersByIdInstructionsByInstructionIdResolveModels"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/instructions/{instructionId}/resolve-parametric": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Resolve the snapshot's parametric blocks against current part data */
        get: operations["getApiV1WorkOrdersByIdInstructionsByInstructionIdResolveParametric"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/instructions/{instructionId}/skip": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Skip a traveler line (audited; requires a reason) */
        post: operations["postApiV1WorkOrdersByIdInstructionsByInstructionIdSkip"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/instructions/{instructionId}/unskip": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["postApiV1WorkOrdersByIdInstructionsByInstructionIdUnskip"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/materials": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1WorkOrdersByIdMaterials"];
        put?: never;
        /** Consume material on a work order */
        post: operations["postApiV1WorkOrdersByIdMaterials"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/materials/{edgeId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete: operations["deleteApiV1WorkOrdersByIdMaterialsByEdgeId"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/produce": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Record serials produced by a work order */
        post: operations["postApiV1WorkOrdersByIdProduce"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/produced": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getApiV1WorkOrdersByIdProduced"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/qualification": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Qualification rollup: requirements in scope, evidence, and gaps */
        get: operations["getApiV1WorkOrdersByIdQualification"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/work-orders/{id}/status": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["putApiV1WorkOrdersByIdStatus"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflows": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List lifecycle definitions
         * @deprecated
         */
        get: operations["getApiV1Workflows"];
        put?: never;
        /**
         * Create a lifecycle definition
         * @deprecated
         */
        post: operations["postApiV1Workflows"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflows/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Get a lifecycle definition
         * @deprecated
         */
        get: operations["getApiV1WorkflowsById"];
        /**
         * Update a lifecycle definition
         * @deprecated
         */
        put: operations["putApiV1WorkflowsById"];
        post?: never;
        /**
         * Delete a lifecycle definition
         * @deprecated
         */
        delete: operations["deleteApiV1WorkflowsById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflows/{id}/approvers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List the approvers of every state of a definition
         * @deprecated
         */
        get: operations["getApiV1WorkflowsByIdApprovers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflows/{id}/states/{stateId}/approvers": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List the approvers of a state
         * @deprecated
         */
        get: operations["getApiV1WorkflowsByIdStatesByStateIdApprovers"];
        /**
         * Replace the approvers of a state
         * @deprecated
         */
        put: operations["putApiV1WorkflowsByIdStatesByStateIdApprovers"];
        /**
         * Add an approver to a state
         * @deprecated
         */
        post: operations["postApiV1WorkflowsByIdStatesByStateIdApprovers"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workflows/{id}/states/{stateId}/approvers/{approverId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /**
         * Remove a state approver
         * @deprecated
         */
        delete: operations["deleteApiV1WorkflowsByIdStatesByStateIdApproversByApproverId"];
        options?: never;
        head?: never;
        /**
         * Update a state approver
         * @deprecated
         */
        patch: operations["patchApiV1WorkflowsByIdStatesByStateIdApproversByApproverId"];
        trace?: never;
    };
    "/api/v1/workflows/{id}/validate": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Validate a lifecycle definition
         * @deprecated
         */
        post: operations["postApiV1WorkflowsByIdValidate"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workspaces": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the current user’s workspace branches */
        get: operations["getApiV1Workspaces"];
        put?: never;
        /** Create a workspace branch on a design */
        post: operations["postApiV1Workspaces"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workspaces/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Get a workspace with its design and item counts */
        get: operations["getApiV1WorkspacesById"];
        put?: never;
        post?: never;
        /** Delete a workspace, and with it any drafts that exist only there */
        delete: operations["deleteApiV1WorkspacesById"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workspaces/{id}/convert-to-change-order": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Create a new change order carrying this workspace’s content */
        post: operations["postApiV1WorkspacesByIdConvertToChangeOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workspaces/{id}/convert-to-eco": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create a new change order carrying this workspace’s content
         * @deprecated
         */
        post: operations["postApiV1WorkspacesByIdConvertToEco"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workspaces/{id}/items": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** List the items on a workspace branch */
        get: operations["getApiV1WorkspacesByIdItems"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workspaces/{id}/items/{masterId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Remove an item from a workspace, discarding the workspace’s changes to it */
        delete: operations["deleteApiV1WorkspacesByIdItemsByMasterId"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workspaces/{id}/merge-to-change-order": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Move this workspace’s content into an existing change order */
        post: operations["postApiV1WorkspacesByIdMergeToChangeOrder"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/workspaces/{id}/merge-to-eco": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Move this workspace’s content into an existing change order
         * @deprecated
         */
        post: operations["postApiV1WorkspacesByIdMergeToEco"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        ErrorResponse: {
            error: {
                code: string;
                details?: string;
                fieldErrors?: {
                    code?: string;
                    field: string;
                    message: string;
                }[];
                message: string;
                requestId?: string;
                timestamp: string;
            };
        };
    };
    responses: {
        /** @description Permission denied */
        Forbidden: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["ErrorResponse"];
            };
        };
        /** @description Not found */
        NotFound: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["ErrorResponse"];
            };
        };
        /** @description Server error */
        ServerError: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["ErrorResponse"];
            };
        };
        /** @description Authentication required */
        Unauthorized: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["ErrorResponse"];
            };
        };
        /** @description Validation error */
        ValidationError: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["ErrorResponse"];
            };
        };
    };
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    getApiV1AdminAiSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminAiSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    config: {
                        apiKey?: string;
                        baseURL?: string;
                        model: string;
                        monthlyTokenBudget?: number;
                        /** @enum {string} */
                        provider: "openai" | "deepseek" | "anthropic" | "gemini" | "ollama";
                    };
                    enabled: boolean;
                    /** @enum {string} */
                    provider: "openai" | "deepseek" | "anthropic" | "gemini" | "ollama";
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminAiSettingsModels: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    apiKey?: string;
                    baseURL?: string;
                    /** @enum {string} */
                    provider: "openai" | "deepseek" | "anthropic" | "gemini" | "ollama";
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            models: {
                                id: string;
                                label: string;
                            }[];
                            source: string;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminAiSettingsTest: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    apiKey?: string;
                    baseURL?: string;
                    model: string;
                    /** @enum {string} */
                    provider: "openai" | "deepseek" | "anthropic" | "gemini" | "ollama";
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AdminApiKeyPolicy: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1AdminApiKeyPolicy: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    defaultExpirationDays?: number | null;
                    maxExpirationDays?: number | null;
                    requireExpiration?: boolean;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AdminApiKeys: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1AdminApiKeysByKeyId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                keyId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    patchApiV1AdminApiKeysByKeyId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                keyId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name?: string;
                    permissions?: {
                        [key: string]: string[];
                    } | null;
                    roles?: string[] | null;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AdminApiKeysByKeyIdActivity: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                keyId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminApiKeysByKeyIdDisable: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                keyId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminApiKeysByKeyIdEnable: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                keyId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AdminCadSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminCadSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    enabled: boolean;
                    maxIterations?: number;
                    scriptTimeoutSeconds?: number;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminCadSettingsTest: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AdminComponentCatalog: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminComponentCatalog: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    categoryId: string;
                    description?: string | null;
                    designNotes?: string | null;
                    dimensions?: ({
                        depth?: number;
                        diameter?: number;
                        height?: number;
                        weight?: number;
                        width?: number;
                    } & {
                        [key: string]: unknown;
                    }) | null;
                    electrical?: {
                        anyPinPeripherals?: boolean;
                        current?: string | null;
                        interface?: string | null;
                        logicVoltage?: number;
                        pinout?: string | null;
                        pins?: {
                            capabilities?: ("adc" | "dac" | "pwm" | "i2c_sda" | "i2c_scl" | "spi" | "uart_tx" | "uart_rx" | "input_only" | "strapping" | "reserved")[];
                            frameworkPin?: string;
                            /** @enum {string} */
                            kind: "io" | "input" | "output" | "power_in" | "power_out" | "ground" | "passive";
                            label: string;
                            note?: string;
                            voltage?: number;
                        }[];
                        platformBoard?: string;
                        power?: string | null;
                        voltage?: string | null;
                    } | null;
                    /**
                     * @default component
                     * @enum {string}
                     */
                    entryType?: "component" | "raw_stock";
                    /** @default [] */
                    mountingFeatures?: ({
                        /** @default {} */
                        specs?: {
                            [key: string]: unknown;
                        };
                        type: string;
                    } & {
                        [key: string]: unknown;
                    })[];
                    name: string;
                    /** @default {} */
                    specs?: {
                        [key: string]: unknown;
                    };
                    stockSizes?: {
                        [key: string]: unknown;
                    }[] | null;
                    /** @default [] */
                    suppliers?: {
                        approximatePrice: number;
                        lastVerified?: string;
                        name: string;
                        partNumber?: string;
                        url?: string;
                    }[];
                    /** @default [] */
                    tags?: string[];
                    /** @default false */
                    verified?: boolean;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AdminComponentCatalogCategories: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminComponentCatalogCategories: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name: string;
                    parentId?: string | null;
                    slug: string;
                    /** @default 0 */
                    sortOrder?: number;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1AdminComponentCatalogCategoriesById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name?: string;
                    parentId?: string | null;
                    slug?: string;
                    /** @default 0 */
                    sortOrder?: number;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1AdminComponentCatalogCategoriesById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminComponentCatalogImport: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    rows: {
                        /** Format: uuid */
                        categoryId?: string;
                        categorySlug?: string;
                        description?: string | null;
                        designNotes?: string | null;
                        dimensions?: ({
                            depth?: number;
                            diameter?: number;
                            height?: number;
                            weight?: number;
                            width?: number;
                        } & {
                            [key: string]: unknown;
                        }) | null;
                        electrical?: {
                            anyPinPeripherals?: boolean;
                            current?: string | null;
                            interface?: string | null;
                            logicVoltage?: number;
                            pinout?: string | null;
                            pins?: {
                                capabilities?: ("adc" | "dac" | "pwm" | "i2c_sda" | "i2c_scl" | "spi" | "uart_tx" | "uart_rx" | "input_only" | "strapping" | "reserved")[];
                                frameworkPin?: string;
                                /** @enum {string} */
                                kind: "io" | "input" | "output" | "power_in" | "power_out" | "ground" | "passive";
                                label: string;
                                note?: string;
                                voltage?: number;
                            }[];
                            platformBoard?: string;
                            power?: string | null;
                            voltage?: string | null;
                        } | null;
                        /**
                         * @default component
                         * @enum {string}
                         */
                        entryType?: "component" | "raw_stock";
                        /** @default [] */
                        mountingFeatures?: ({
                            /** @default {} */
                            specs?: {
                                [key: string]: unknown;
                            };
                            type: string;
                        } & {
                            [key: string]: unknown;
                        })[];
                        name: string;
                        /** @default {} */
                        specs?: {
                            [key: string]: unknown;
                        };
                        stockSizes?: {
                            [key: string]: unknown;
                        }[] | null;
                        /** @default [] */
                        suppliers?: {
                            approximatePrice: number;
                            lastVerified?: string;
                            name: string;
                            partNumber?: string;
                            url?: string;
                        }[];
                        /** @default [] */
                        tags?: string[];
                        /** @default false */
                        verified?: boolean;
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AdminComponentCatalogById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1AdminComponentCatalogById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    categoryId?: string;
                    description?: string | null;
                    designNotes?: string | null;
                    dimensions?: ({
                        depth?: number;
                        diameter?: number;
                        height?: number;
                        weight?: number;
                        width?: number;
                    } & {
                        [key: string]: unknown;
                    }) | null;
                    electrical?: {
                        anyPinPeripherals?: boolean;
                        current?: string | null;
                        interface?: string | null;
                        logicVoltage?: number;
                        pinout?: string | null;
                        pins?: {
                            capabilities?: ("adc" | "dac" | "pwm" | "i2c_sda" | "i2c_scl" | "spi" | "uart_tx" | "uart_rx" | "input_only" | "strapping" | "reserved")[];
                            frameworkPin?: string;
                            /** @enum {string} */
                            kind: "io" | "input" | "output" | "power_in" | "power_out" | "ground" | "passive";
                            label: string;
                            note?: string;
                            voltage?: number;
                        }[];
                        platformBoard?: string;
                        power?: string | null;
                        voltage?: string | null;
                    } | null;
                    /**
                     * @default component
                     * @enum {string}
                     */
                    entryType?: "component" | "raw_stock";
                    /** @default [] */
                    mountingFeatures?: ({
                        /** @default {} */
                        specs?: {
                            [key: string]: unknown;
                        };
                        type: string;
                    } & {
                        [key: string]: unknown;
                    })[];
                    name?: string;
                    /** @default {} */
                    specs?: {
                        [key: string]: unknown;
                    };
                    stockSizes?: {
                        [key: string]: unknown;
                    }[] | null;
                    /** @default [] */
                    suppliers?: {
                        approximatePrice: number;
                        lastVerified?: string;
                        name: string;
                        partNumber?: string;
                        url?: string;
                    }[];
                    /** @default [] */
                    tags?: string[];
                    /** @default false */
                    verified?: boolean;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1AdminComponentCatalogById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AdminConnectedApps: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1AdminConnectedAppsByAppId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                appId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AdminItemTypeConfigs: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminItemTypeConfigs: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    config: {
                        [key: string]: unknown;
                    };
                    itemType: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AdminItemTypeConfigsByItemType: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                itemType: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AdminJobs: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AdminJobsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminJobsByIdCancel: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminJobsByIdRetry: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminReloadConfig: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AdminSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    description?: string;
                    jsonValue?: unknown;
                    key: string;
                    value?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1AdminSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminThreadCacheCleanup: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    maxAgeDays?: number;
                    maxInvalidatedAgeHours?: number;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminThreadCacheClear: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    confirm?: boolean;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AdminThreadCacheStats: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AdminThreadCacheWarm: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    itemIds: string[];
                    request?: {
                        [key: string]: unknown;
                    };
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AdminVaultConfig: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AiChat: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    data?: {
                        /** Format: uuid */
                        designId?: string;
                        /** @enum {string} */
                        mode?: "chat" | "search";
                        page?: {
                            /** Format: uuid */
                            designId?: string;
                            /** Format: uuid */
                            itemId?: string;
                            /** Format: uuid */
                            programId?: string;
                        };
                        /** Format: uuid */
                        programId?: string;
                        /** Format: uuid */
                        sessionId?: string;
                    };
                    forwardedProps?: {
                        data?: {
                            /** Format: uuid */
                            designId?: string;
                            /** @enum {string} */
                            mode?: "chat" | "search";
                            page?: {
                                /** Format: uuid */
                                designId?: string;
                                /** Format: uuid */
                                itemId?: string;
                                /** Format: uuid */
                                programId?: string;
                            };
                            /** Format: uuid */
                            programId?: string;
                            /** Format: uuid */
                            sessionId?: string;
                        };
                    } & {
                        [key: string]: unknown;
                    };
                    messages: ({
                        content?: unknown;
                        parts?: ({
                            type: string;
                        } & {
                            [key: string]: unknown;
                        })[];
                        role: string;
                    } & {
                        [key: string]: unknown;
                    })[];
                } & {
                    [key: string]: unknown;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AiConfirmationsRespond: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    approved: boolean;
                    confirmationToken: string;
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            /** @enum {string} */
                            status: "approved" | "cancelled";
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AiDialogsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AiSessions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AiSessions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    designId?: string;
                    page?: {
                        /** Format: uuid */
                        designId?: string;
                        /** Format: uuid */
                        itemId?: string;
                        /** Format: uuid */
                        programId?: string;
                    };
                    /** Format: uuid */
                    programId?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AiSessionsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1AiSessionsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AiSessionsByIdMessages: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AiSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1AiSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    config: {
                        apiKey?: string;
                        baseURL?: string;
                        model: string;
                        monthlyTokenBudget?: number;
                        /** @enum {string} */
                        provider: "openai" | "deepseek" | "anthropic" | "gemini" | "ollama";
                    };
                    enabled?: boolean;
                    /** Format: uuid */
                    programId?: string;
                    /** @enum {string} */
                    provider: "openai" | "deepseek" | "anthropic" | "gemini" | "ollama";
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AiSettings: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    config: {
                        apiKey?: string;
                        baseURL?: string;
                        model: string;
                        monthlyTokenBudget?: number;
                        /** @enum {string} */
                        provider: "openai" | "deepseek" | "anthropic" | "gemini" | "ollama";
                    };
                    enabled?: boolean;
                    /** Format: uuid */
                    programId?: string;
                    /** @enum {string} */
                    provider: "openai" | "deepseek" | "anthropic" | "gemini" | "ollama";
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AuthApiKeys: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AuthApiKeys: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: date-time */
                    expiresAt?: string;
                    name: string;
                    permissions?: {
                        [key: string]: string[];
                    } | null;
                    roles?: string[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1AuthApiKeysByKeyId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                keyId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    patchApiV1AuthApiKeysByKeyId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                keyId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    name?: string;
                    permissions?: {
                        [key: string]: string[];
                    } | null;
                    roles?: string[] | null;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AuthApiKeysByKeyIdActivity: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                keyId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AuthApiKeysByKeyIdDisable: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                keyId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AuthApiKeysByKeyIdEnable: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                keyId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AuthApiKeysByKeyIdRotate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                keyId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AuthCallbackGithub: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AuthCallbackGoogle: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AuthConnectedApps: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            connectedApps: {
                                /** @enum {string} */
                                access: "read" | "write";
                                appHost: string;
                                appName: string;
                                connectedAt: string;
                                expiresAt: string | null;
                                id: string;
                                lastUsedAt: string | null;
                                /** @enum {string} */
                                status: "active" | "expired";
                            }[];
                            serverUrl: string | null;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AuthConnectedAppsRequest: {
        parameters: {
            query: {
                request: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            app: {
                                appHost: string;
                                appName: string;
                                /** @enum {string} */
                                requestedAccess: "read" | "write";
                                returnHost: string;
                                returnsToThisComputer: boolean;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AuthConnectedAppsRequest: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    access: ("read" | "write") | null;
                    request: string;
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            redirectTo: string;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1AuthConnectedAppsByAppId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                appId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            success: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AuthGithub: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AuthGoogle: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AuthLogin: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    password: string;
                    username: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1AuthLogout: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1AuthPassword: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    currentPassword: string;
                    password: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AuthPermissions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AuthProviders: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            github: boolean;
                            google: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1AuthSession: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1BranchItemsByIdPullFromMain: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    mainItemId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1BranchItemsByIdRebase: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    newBaseItemId: string;
                    resolutions?: {
                        [key: string]: unknown;
                    };
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1BranchesById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1BranchesById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @constant */
                    isArchived?: true;
                    isLocked?: boolean;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1BranchesByIdCommits: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1BranchesByIdItems: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1BranchesByIdStatus: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrders: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ChangeOrders: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    designIds: string[];
                } & {
                    [key: string]: unknown;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersEditable: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1ChangeOrdersById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    /** @enum {string} */
                    changeType?: "ECO" | "ECN" | "Deviation" | "MCO" | "XCO";
                    commitMessage?: string;
                    description?: string | null;
                    impactDescription?: string | null;
                    implementationDate?: string | null;
                    name?: string | null;
                    priority?: ("low" | "medium" | "high" | "critical") | null;
                    reasonForChange?: string | null;
                    riskLevel?: ("low" | "medium" | "high" | "critical") | null;
                    state?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1ChangeOrdersById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdAffectedItems: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ChangeOrdersByIdAffectedItems: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    affectedItemId?: string | null;
                    affectedItemMasterId?: string | null;
                    /** @enum {string} */
                    changeAction: "release" | "revise" | "obsolete" | "promote";
                    changeDescription?: string | null;
                    currentRevision?: string | null;
                    currentState?: string | null;
                    newItemData?: {
                        [key: string]: unknown;
                    } | null;
                    newItemType?: string | null;
                    replacementItemId?: string | null;
                } | {
                    items: {
                        affectedItemId?: string | null;
                        affectedItemMasterId?: string | null;
                        /** @enum {string} */
                        changeAction: "release" | "revise" | "obsolete" | "promote";
                        changeDescription?: string | null;
                        currentRevision?: string | null;
                        currentState?: string | null;
                        newItemData?: {
                            [key: string]: unknown;
                        } | null;
                        newItemType?: string | null;
                        replacementItemId?: string | null;
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1ChangeOrdersByIdAffectedItems: {
        parameters: {
            query?: {
                itemId?: string;
                itemMasterId?: string;
                discardBranchChanges?: "true" | "false";
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            success: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ChangeOrdersByIdAffectedItemsPreview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    itemIds: string[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    patchApiV1ChangeOrdersByIdAffectedItemsByAffectedItemIdInitialRevision: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                affectedItemId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    revision: string | null;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdApprovals: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ChangeOrdersByIdApprovals: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    comments?: string;
                    /** Format: uuid */
                    roleId?: string;
                    /** @enum {string} */
                    vote: "approved" | "rejected";
                } & {
                    [key: string]: unknown;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdApprovalsCanApprove: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdApprovalsByStateId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stateId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ChangeOrdersByIdApprovalsByStateId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stateId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    comments?: string;
                    /** Format: uuid */
                    roleId?: string;
                    /** @enum {string} */
                    vote: "approved" | "rejected";
                } & {
                    [key: string]: unknown;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ChangeOrdersByIdBomChanges: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /**
                     * @default add
                     * @enum {string}
                     */
                    action?: "add" | "remove" | "modify";
                    /** Format: uuid */
                    childItemId: string;
                    findNumber?: number;
                    /** Format: uuid */
                    parentItemId: string;
                    /** @default 1 */
                    quantity?: number;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1ChangeOrdersByIdBomChanges: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdBranchHistory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdBranchHistoryGraph: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ChangeOrdersByIdCheckout: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    itemId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdConflictReviews: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ChangeOrdersByIdConflictReviews: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    conflictType: string;
                    /** Format: uuid */
                    itemMasterId: string;
                    notes?: string;
                    theirEcoId?: string | null;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1ChangeOrdersByIdConflictReviews: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdConflicts: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdDesigns: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ChangeOrdersByIdDesigns: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    designId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdDesignsByDesignIdStructure: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                designId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdImpactAssessment: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ChangeOrdersByIdImpactAssessment: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @default true */
                    includeCrossChanges?: boolean;
                    /** @default true */
                    includeDocuments?: boolean;
                    /** @default 15 */
                    maxDepth?: number;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdItemsByItemIdAncestors: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                itemId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdRelease: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ChangeOrdersByIdResolveConflicts: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    resolutions: {
                        fieldResolutions?: {
                            [key: string]: "ours" | "theirs";
                        };
                        /** Format: uuid */
                        itemId: string;
                        /** @enum {string} */
                        resolution?: "keep_ours" | "keep_theirs" | "skip";
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdRisks: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ChangeOrdersByIdRisks: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdSummary: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdWorkflow: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ChangeOrdersByIdWorkflow: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    workflowDefinitionId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdWorkflowHistory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdWorkflowStatesByStateIdApprovers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stateId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1ChangeOrdersByIdWorkflowStatesByStateIdApprovers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stateId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    approvers: {
                        /** Format: uuid */
                        id: string;
                        /** @default true */
                        isRequired?: boolean;
                        /** @enum {string} */
                        type: "user" | "role";
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdWorkflowStructure: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1ChangeOrdersByIdWorkflowStructure: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    states: {
                        color?: string;
                        description?: string;
                        /** @enum {string} */
                        finalKind?: "release" | "cancel" | "complete";
                        id: string;
                        instructions?: string;
                        isFinal?: boolean;
                        isInitial?: boolean;
                        name: string;
                        phaseId?: string;
                        position?: {
                            x: number;
                            y: number;
                        };
                    }[];
                    transitions: {
                        actions?: ({
                            config: {
                                recipients: {
                                    id: string;
                                    /** @enum {string} */
                                    type: "user" | "role";
                                }[];
                                /** @constant */
                                templateId: "workflow_transition";
                            };
                            /** @enum {string} */
                            executeOn: "before" | "after";
                            id: string;
                            name: string;
                            /** @constant */
                            type: "send_notification";
                        } | {
                            config: {
                                fieldName: string;
                                value: string | number | boolean;
                            };
                            /** @enum {string} */
                            executeOn: "before" | "after";
                            id: string;
                            name: string;
                            /** @constant */
                            type: "update_field";
                        })[];
                        approvalRequirement?: {
                            requiredCount: number;
                        };
                        description?: string;
                        fromStateId: string;
                        guards?: ({
                            config: {
                                fieldName: string;
                                /** @enum {string} */
                                operator: "equals" | "not_equals" | "contains" | "is_empty" | "is_not_empty" | "greater_than" | "less_than" | "greater_or_equal" | "less_or_equal";
                                value?: string | number | boolean;
                            };
                            errorMessage?: string;
                            id: string;
                            name: string;
                            /** @constant */
                            type: "field_value";
                        } | {
                            config: {
                                requireAll?: boolean;
                                requiredRoles: string[];
                            };
                            errorMessage?: string;
                            id: string;
                            name: string;
                            /** @constant */
                            type: "user_role";
                        })[];
                        id: string;
                        labelPosition?: {
                            x: number;
                            y: number;
                        };
                        name: string;
                        toStateId: string;
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ChangeOrdersByIdWorkflowTransition: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ChangeOrdersByIdWorkflowTransition: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    comments?: string;
                    toStateId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ChangeOrdersByIdWorkflowValidateTransition: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    comments?: string;
                    toStateId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1CommitsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1CommitsByIdDiff: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1CommitsByIdItems: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DashboardCharts: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DashboardStats: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignEngineSessions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1DesignEngineSessions: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    aiChatSessionId?: string;
                    description: string;
                    /** Format: uuid */
                    designId?: string;
                    /** Format: uuid */
                    programId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignEngineSessionsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    patchApiV1DesignEngineSessionsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    artifacts?: {
                        [key: string]: unknown;
                    };
                    description?: string;
                    /** @enum {string} */
                    stage?: "idle" | "toolset_establishment" | "toolset_review" | "requirements_drafting" | "requirements_review" | "bom_drafting" | "bom_review" | "electronics_drafting" | "electronics_review" | "cad_generation" | "cad_review" | "assembly_composition" | "assembly_review" | "firmware_drafting" | "firmware_review" | "simulation" | "simulation_review" | "work_instructions_drafting" | "work_instructions_review" | "materialization" | "complete" | "error";
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignEngineSessionsByIdFiles: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignEngineSessionsByIdFilesByFileId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1DesignEngineSessionsByIdFork: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    includeLlmHistory?: boolean;
                    title?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignEngineSessionsByIdMaterialize: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1DesignEngineSessionsByIdMaterialize: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignEngineSessionsByIdSnapshots: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignEngineSessionsByIdSnapshotsBySnapshotId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                snapshotId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1DesignEngineSessionsByIdStream: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    action: "start_toolset" | "start_requirements" | "start_bom" | "start_cad_generation" | "start_assembly_composition" | "start_electronics" | "start_firmware" | "start_work_instructions" | "plan_simulation" | "run_simulation" | "select_checks" | "run_correction" | "decide_changes" | "revise_board" | "revise_firmware" | "revise_work_instruction" | "regenerate_part" | "resume" | "confirm_toolset" | "confirm_requirements" | "confirm_bom" | "confirm_cad" | "confirm_assembly" | "confirm_electronics" | "confirm_firmware" | "confirm_simulation" | "confirm_work_instructions" | "answer_clarification" | "send_message" | "revise" | "reopen_stage";
                    answer?: string;
                    decisions?: {
                        approved: boolean;
                        changeId: string;
                        note?: string;
                    }[];
                    feedback?: string;
                    force?: boolean;
                    message?: string;
                    questionId?: string;
                    queue?: boolean;
                    selection?: {
                        [key: string]: boolean;
                    };
                    /** @enum {string} */
                    targetStage?: "toolset_review" | "requirements_review" | "bom_review";
                    tempId?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1DesignEngineSessionsByIdVariant: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    changeBrief: string;
                    title?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1Designs: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1Designs: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    cloneSourceDesignId?: string | null;
                    code: string;
                    description?: string | null;
                    /**
                     * @default Engineering
                     * @enum {string}
                     */
                    designType?: "Engineering" | "Library" | "Family";
                    name: string;
                    parentDesignId?: string | null;
                    plannedQuantity?: number | null;
                    programId?: string | null;
                    workflowPolicies?: {
                        Deviation?: string | null;
                        ECN?: string | null;
                        ECO?: string | null;
                        MCO?: string | null;
                        XCO?: string | null;
                    };
                };
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            design: {
                                code: string;
                                /** Format: uuid */
                                id: string;
                                name: string;
                                programId: string | null;
                            } & {
                                [key: string]: unknown;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsFamilies: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByDesignIdArchitecture: {
        parameters: {
            query?: {
                branch?: string;
                tag?: string;
                commit?: string;
            };
            header?: never;
            path: {
                designId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            context: {
                                id: string | null;
                                /** @enum {string} */
                                type: "released" | "branch" | "tag" | "commit";
                            };
                            designCode: string;
                            /** Format: uuid */
                            designId: string;
                            designName: string;
                            interfaces: {
                                ends: {
                                    /** Format: uuid */
                                    elementItemId: string;
                                    portId: string | null;
                                    portMissing: boolean;
                                    /** Format: uuid */
                                    relationshipId: string;
                                }[];
                                /** Format: uuid */
                                itemId: string;
                                itemNumber: string;
                                kind: string | null;
                                /** Format: uuid */
                                masterId: string;
                                name: string | null;
                                revision: string;
                                state: string;
                            }[];
                            layout: {
                                [key: string]: {
                                    x: number;
                                    y: number;
                                };
                            };
                            roots: {
                                allocatedRequirements: {
                                    /** Format: uuid */
                                    itemId: string;
                                    itemNumber: string;
                                    itemType: string;
                                    /** Format: uuid */
                                    masterId: string;
                                    name: string | null;
                                    /** Format: uuid */
                                    relationshipId: string;
                                    revision: string;
                                    state: string;
                                    suspect: boolean;
                                    suspectReasons: ("source_revised" | "target_revised")[];
                                }[];
                                children: unknown[];
                                description: string | null;
                                elementKind: string | null;
                                /** Format: uuid */
                                itemId: string;
                                itemNumber: string;
                                /** Format: uuid */
                                masterId: string;
                                name: string | null;
                                ports: {
                                    description?: string;
                                    /** @enum {string} */
                                    direction: "in" | "out" | "inout";
                                    /** Format: uuid */
                                    id: string;
                                    name: string;
                                }[];
                                realizedBy: {
                                    /** Format: uuid */
                                    itemId: string;
                                    itemNumber: string;
                                    itemType: string;
                                    /** Format: uuid */
                                    masterId: string;
                                    name: string | null;
                                    /** Format: uuid */
                                    relationshipId: string;
                                    revision: string;
                                    state: string;
                                    suspect: boolean;
                                    suspectReasons: ("source_revised" | "target_revised")[];
                                }[];
                                /** Format: uuid */
                                relationshipId?: string;
                                revision: string;
                                state: string;
                            }[];
                            totals: {
                                allocated: number;
                                elements: number;
                                realized: number;
                                suspect: number;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1DesignsByDesignIdArchitectureInterfaceEndsByRelationshipId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                designId: string;
                relationshipId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            success: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1DesignsByDesignIdArchitectureInterfaces: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                designId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    ends: ({
                        /** Format: uuid */
                        elementId: string;
                        /** Format: uuid */
                        portId: string;
                    } | {
                        /** Format: uuid */
                        elementId: string;
                        newPort: {
                            /** @enum {string} */
                            direction: "in" | "out" | "inout";
                            name: string;
                        };
                    })[];
                    kind?: ("power" | "data" | "mechanical" | "fluid" | "thermal" | "other") | null;
                    name?: string | null;
                };
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            /** Format: uuid */
                            interfaceId: string;
                            itemNumber: string;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1DesignsByDesignIdArchitectureInterfacesByInterfaceIdEnds: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                designId: string;
                interfaceId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    end: {
                        /** Format: uuid */
                        elementId: string;
                        /** Format: uuid */
                        portId: string;
                    } | {
                        /** Format: uuid */
                        elementId: string;
                        newPort: {
                            /** @enum {string} */
                            direction: "in" | "out" | "inout";
                            name: string;
                        };
                    };
                };
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            /** Format: uuid */
                            relationshipId: string;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1DesignsByDesignIdArchitectureLayout: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                designId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    positions: {
                        [key: string]: {
                            x: number;
                            y: number;
                        };
                    };
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            layout: {
                                [key: string]: {
                                    x: number;
                                    y: number;
                                };
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1DesignsByDesignIdArchitectureLayout: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                designId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            success: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByDesignIdGapAnalysis: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                designId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1DesignsByDesignIdGapAnalysis: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                designId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    includeDomains?: ("requirements" | "engineering" | "manufacturing" | "validation")[];
                    includeSeverities?: ("critical" | "major" | "minor")[];
                    includeTypes?: ("unallocated_requirement" | "unsatisfied_requirement" | "unverified_requirement" | "suspect_requirement" | "untested_part" | "unmapped_ebom_item" | "orphan_mbom_item" | "missing_documentation")[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByDesignIdRequirementsCoverage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                designId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByDesignIdRequirementsExport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                designId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByDesignIdRtm: {
        parameters: {
            query?: {
                branch?: string;
                tag?: string;
                commit?: string;
            };
            header?: never;
            path: {
                designId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            context: {
                                id: string | null;
                                /** @enum {string} */
                                type: "released" | "branch" | "tag" | "commit";
                            };
                            designCode: string;
                            /** Format: uuid */
                            designId: string;
                            designName: string;
                            rows: {
                                allocatedTo: {
                                    /** Format: uuid */
                                    itemId: string;
                                    itemNumber: string;
                                    itemType: string;
                                    /** Format: uuid */
                                    masterId: string;
                                    name: string | null;
                                    realizedBy?: {
                                        /** Format: uuid */
                                        itemId: string;
                                        itemNumber: string;
                                        itemType: string;
                                        /** Format: uuid */
                                        masterId: string;
                                        name: string | null;
                                        /** Format: uuid */
                                        relationshipId: string;
                                        revision: string;
                                        state: string;
                                        suspect: boolean;
                                        suspectReasons: ("source_revised" | "target_revised")[];
                                    }[];
                                    /** Format: uuid */
                                    relationshipId: string;
                                    revision: string;
                                    state: string;
                                    suspect: boolean;
                                    suspectReasons: ("source_revised" | "target_revised")[];
                                }[];
                                gaps: ("not_allocated" | "not_satisfied" | "not_verified")[];
                                requirement: {
                                    /** Format: uuid */
                                    id: string;
                                    itemNumber: string;
                                    /** Format: uuid */
                                    masterId: string;
                                    name: string | null;
                                    priority: string | null;
                                    requirementType: string | null;
                                    revision: string;
                                    state: string;
                                    verificationMethod: string | null;
                                    verificationStatus: string | null;
                                };
                                satisfiedBy: {
                                    /** Format: uuid */
                                    itemId: string;
                                    itemNumber: string;
                                    itemType: string;
                                    /** Format: uuid */
                                    masterId: string;
                                    name: string | null;
                                    /** Format: uuid */
                                    relationshipId: string;
                                    revision: string;
                                    state: string;
                                    suspect: boolean;
                                    suspectReasons: ("source_revised" | "target_revised")[];
                                }[];
                                suspectCount: number;
                                verified: boolean;
                                verifiedBy: {
                                    executionStatus: string | null;
                                    /** Format: uuid */
                                    itemId: string;
                                    itemNumber: string;
                                    itemType: string;
                                    lastExecutedAt: string | null;
                                    /** Format: uuid */
                                    masterId: string;
                                    name: string | null;
                                    /** Format: uuid */
                                    relationshipId: string;
                                    revision: string;
                                    state: string;
                                    suspect: boolean;
                                    suspectReasons: ("source_revised" | "target_revised")[];
                                }[];
                            }[];
                            totals: {
                                allocated: number;
                                gaps: {
                                    not_allocated: number;
                                    not_satisfied: number;
                                    not_verified: number;
                                };
                                satisfied: number;
                                suspect: number;
                                total: number;
                                verified: number;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByDesignIdTestCoverage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                designId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByDesignIdVerificationGaps: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                designId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1DesignsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    cloneSourceDesignId?: string | null;
                    code?: string;
                    description?: string | null;
                    name?: string;
                    parentDesignId?: string | null;
                    plannedQuantity?: number | null;
                    programId?: string | null;
                    workflowPolicies?: {
                        Deviation?: string | null;
                        ECN?: string | null;
                        ECO?: string | null;
                        MCO?: string | null;
                        XCO?: string | null;
                    };
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1DesignsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByIdBranches: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1DesignsByIdBranches: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @constant */
                    branchType: "eco";
                    /** Format: uuid */
                    changeOrderItemId: string;
                } | {
                    /** @constant */
                    branchType: "workspace";
                    name: string;
                } | {
                    /** @constant */
                    branchType: "release";
                    name: string;
                    /** Format: uuid */
                    sourceTagId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByIdChangeOrders: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1DesignsByIdClone: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    code: string;
                    description?: string;
                    name: string;
                    /** Format: uuid */
                    programId?: string;
                    suffixItemNumbers?: boolean;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByIdCrossReferences: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1DesignsByIdCrossReferences: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    branchId?: string | null;
                    notes?: string;
                    /** Format: uuid */
                    referencedItemId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1DesignsByIdCrossReferences: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    branchId?: string | null;
                    itemIds?: string[];
                    parentBomRelationshipId?: string | null;
                    /** Format: uuid */
                    refId?: string;
                    suffixItemNumber?: boolean;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1DesignsByIdCrossReferences: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByIdDetails: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByIdEcos: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByIdGraph: {
        parameters: {
            query?: {
                direction?: "all" | "up" | "down";
                itemTypes?: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            availableItemTypes: {
                                count: number;
                                itemType: string;
                            }[];
                            edges: {
                                data: {
                                    [key: string]: unknown;
                                };
                                id: string;
                                label: string;
                                source: string;
                                target: string;
                            }[];
                            nodes: {
                                data: {
                                    [key: string]: unknown;
                                };
                                id: string;
                                position: {
                                    x: number;
                                    y: number;
                                };
                                type: string;
                            }[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByIdHistoryGraph: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByIdItems: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1DesignsByIdItems: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    changeDescription?: string;
                    /** Format: uuid */
                    itemId: string;
                    /**
                     * @default usage_copy
                     * @enum {string}
                     */
                    mode?: "usage_copy" | "cross_design_ref";
                    suffixItemNumber?: boolean;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1DesignsByIdItems: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    patchApiV1DesignsByIdItems: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    branchId?: string | null;
                    /** Format: uuid */
                    itemId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByIdMembers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1DesignsByIdMembers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    designId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1DesignsByIdMembers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByIdStatus: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByIdStructure: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DesignsByIdTags: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1DesignsByIdTags: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    description?: string;
                    name: string;
                    /**
                     * @default baseline
                     * @enum {string}
                     */
                    tagType?: "baseline" | "release" | "milestone" | "eco-release";
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1DocumentsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1DocumentsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    commitMessage?: string;
                    description?: string | null;
                    fileId?: string | null;
                    fileName?: string | null;
                    fileSize?: number | null;
                    mimeType?: string | null;
                    name?: string | null;
                    state?: string;
                    storagePath?: string | null;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1DocumentsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1EnterpriseSearch: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1EnterpriseSearchResults: {
        parameters: {
            query?: {
                globalSearch?: string;
                limit?: number;
                offset?: number;
                sortField?: string;
                sortDirection?: "asc" | "desc";
                columnFilters?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            items: {
                                createdAt: string | null;
                                designCode: string | null;
                                designId: string | null;
                                designName: string | null;
                                /** Format: uuid */
                                id: string;
                                itemNumber: string;
                                itemType: string;
                                modifiedAt: string | null;
                                name: string | null;
                                programCode: string | null;
                                programId: string | null;
                                programName: string | null;
                                revision: string | null;
                                state: string | null;
                            }[];
                            total: number;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1Events: {
        parameters: {
            query?: {
                type?: string;
                beforeSeq?: string;
                limit?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            events: {
                                actorId: string | null;
                                branchId: string | null;
                                causationId: string | null;
                                correlationId: string | null;
                                designId: string | null;
                                /** Format: uuid */
                                id: string;
                                occurredAt: string;
                                payload: {
                                    [key: string]: unknown;
                                };
                                programId: string | null;
                                schemaVersion: number;
                                seq: number;
                                subjectId: string | null;
                                subjectMasterId: string | null;
                                subjectType: string | null;
                                type: string;
                            }[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1EventsConsumers: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            consumers: {
                                abandonedAt: string | null;
                                failureCount: number;
                                id: string;
                                lag: number;
                                lastError: string | null;
                                lastErrorAt: string | null;
                                lastErrorSeq: number | null;
                                lastSeq: number;
                                nextAttemptAt: string | null;
                                parkedAt: string | null;
                                registeredHere: boolean;
                                updatedAt: string;
                            }[];
                            latestSeq: number;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1EventsConsumersById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            forgotten: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1EventsConsumersByIdResume: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            abandonedAt: string | null;
                            failureCount: number;
                            id: string;
                            lastError: string | null;
                            lastErrorAt: string | null;
                            lastErrorSeq: number | null;
                            lastSeq: number;
                            nextAttemptAt: string | null;
                            parkedAt: string | null;
                            updatedAt: string;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1EventsConsumersByIdSkip: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            abandonedAt: string | null;
                            failureCount: number;
                            id: string;
                            lastError: string | null;
                            lastErrorAt: string | null;
                            lastErrorSeq: number | null;
                            lastSeq: number;
                            nextAttemptAt: string | null;
                            parkedAt: string | null;
                            updatedAt: string;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1EventsTypes: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            types: {
                                description: string;
                                schemaVersion: number;
                                subjectType: string | null;
                                type: string;
                            }[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1Extensions: {
        parameters: {
            query?: {
                on?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            extensions: {
                                description: string | null;
                                disabledBy: ("operator" | "extension") | null;
                                enabled: boolean;
                                id: string;
                                on: string;
                                /** @enum {string} */
                                phase: "guard" | "in-transaction" | "consumed";
                                source: string;
                                when: {
                                    [key: string]: unknown;
                                } | null;
                            }[];
                            operations: {
                                description: string;
                                operation: string;
                            }[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1Files: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1FilesBatchCheckin: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    fileIds: string[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1FilesBatchCheckout: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    fileIds: string[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1FilesByFileId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1FilesByFileIdAnnotations: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1FilesByFileIdAnnotations: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    color: string;
                    contents?: string | null;
                    geometry: {
                        /** @constant */
                        kind: "highlight";
                        rect: {
                            height: number;
                            width: number;
                            x: number;
                            y: number;
                        };
                    } | {
                        /** @constant */
                        kind: "rect";
                        rect: {
                            height: number;
                            width: number;
                            x: number;
                            y: number;
                        };
                    } | {
                        /** @constant */
                        kind: "ink";
                        strokes: {
                            x: number;
                            y: number;
                        }[][];
                        width: number;
                    } | {
                        anchor: {
                            x: number;
                            y: number;
                        };
                        /** @constant */
                        kind: "note";
                    } | {
                        anchor: {
                            x: number;
                            y: number;
                        };
                        fontSize: number;
                        /** @constant */
                        kind: "text";
                    };
                    pageNumber: number;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1FilesByFileIdAnnotationsByAnnotationId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
                annotationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    patchApiV1FilesByFileIdAnnotationsByAnnotationId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
                annotationId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    color?: string;
                    contents?: string | null;
                    geometry?: {
                        /** @constant */
                        kind: "highlight";
                        rect: {
                            height: number;
                            width: number;
                            x: number;
                            y: number;
                        };
                    } | {
                        /** @constant */
                        kind: "rect";
                        rect: {
                            height: number;
                            width: number;
                            x: number;
                            y: number;
                        };
                    } | {
                        /** @constant */
                        kind: "ink";
                        strokes: {
                            x: number;
                            y: number;
                        }[][];
                        width: number;
                    } | {
                        anchor: {
                            x: number;
                            y: number;
                        };
                        /** @constant */
                        kind: "note";
                    } | {
                        anchor: {
                            x: number;
                            y: number;
                        };
                        fontSize: number;
                        /** @constant */
                        kind: "text";
                    };
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    patchApiV1FilesByFileIdApplicability: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    applicability: {
                        any: {
                            all: {
                                family: string;
                                values: string[];
                            }[];
                        }[];
                    } | null;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1FilesByFileIdCadNodes: {
        parameters: {
            query?: {
                branchId?: string;
            };
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1FilesByFileIdCadNodesLink: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    nodeKey: string;
                    partItemId: string | null;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1FilesByFileIdCadNodesReset: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    nodeKey: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    patchApiV1FilesByFileIdCategory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    category: ("cad_model" | "drawing" | "specification" | "analysis" | "reference" | "other") | null;
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            file: {
                                /** @enum {string} */
                                categorySource: "auto" | "manual";
                                fileCategory: string | null;
                                /** Format: uuid */
                                id: string;
                                isPrimaryModel: boolean;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1FilesByFileIdCheckin: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "multipart/form-data": {
                    /**
                     * Format: uuid
                     * @description The file this version was derived from, recorded with its version: the native file a STEP was exported from, say. Any version of a file of the same item, on main or on the same branch. Omitted, the file keeps the source it had, with the source version unknown.
                     */
                    derivativeSourceFileId?: string;
                    description?: string;
                    /**
                     * Format: binary
                     * @description The new version. Omit only to unlock.
                     */
                    file?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1FilesByFileIdCheckout: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1FilesByFileIdContent: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description File content, inline. 415 if the format is not previewable, 413 if it exceeds the preview size ceiling. */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": unknown;
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1FilesByFileIdConvert: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": {
                    /**
                     * @description Split a multi-solid assembly into one mesh per solid instead of one mesh for the whole file.
                     * @default false
                     */
                    decompose?: boolean;
                    /**
                     * @default standard
                     * @enum {string}
                     */
                    meshQuality?: "preview" | "standard" | "high";
                    /** @description Derivative formats to store: `glb` (the web viewer format) and/or `stl` (3D printing, CAM, import into other tools). Omitted, the server uses its configured default, `CAD_DEFAULT_OUTPUT_FORMATS` — both unless the deployment changes it. STL is stored regardless when `decompose` is true, and as a fallback when none of the requested formats could be produced (an IGES source has no GLB). */
                    outputFormats?: ("glb" | "stl")[];
                    /**
                     * Format: uuid
                     * @description Attach the converted mesh to this item instead of the source file’s own — e.g. a STEP held on a Document producing an STL on the Part.
                     */
                    targetItemId?: string;
                };
            };
        };
        responses: {
            /** @description Conversion queued */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            /** Format: uuid */
                            jobId: string;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1FilesByFileIdDownload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1FilesByFileIdForceUnlock: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1FilesByFileIdLockStatus: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1FilesByFileIdMetadata: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1FilesByFileIdStructure: {
        parameters: {
            query?: {
                resolve?: "true" | "false";
            };
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            /** Format: uuid */
                            fileId: string;
                            /** @description Present when `resolve=true`; empty when there is no snapshot. */
                            resolvedReferences?: {
                                fileName: string;
                                fileVersion: number | null;
                                itemId: string | null;
                                itemName: string | null;
                                itemNumber: string | null;
                                occurrencePaths: string[][];
                                path: string;
                                /** @enum {string} */
                                reason?: "file-not-found" | "file-deleted" | "file-other-branch" | "reference-not-found" | "reference-ambiguous";
                                requestedFileId: string | null;
                                resolved: boolean;
                                resolvedFileId: string | null;
                            }[];
                            snapshot: {
                                cadSystem: string;
                                generator: string;
                                references: {
                                    /** Format: uuid */
                                    fileId?: string;
                                    fileName: string;
                                    occurrencePaths: string[][];
                                    path: string;
                                }[];
                                rows: {
                                    cadLine?: string;
                                    /** @enum {string} */
                                    class: "external" | "library" | "local";
                                    itemName?: string;
                                    itemNumber?: string;
                                    label: string;
                                    name: string;
                                    occurrencePaths: string[][];
                                    parentRowKey?: string | null;
                                    properties?: {
                                        [key: string]: string;
                                    };
                                    quantity: number;
                                    rowKey: string;
                                    unit?: string;
                                }[];
                                /** @constant */
                                schemaVersion: 2;
                            } | null;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1FilesByFileIdStructure: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    cadSystem: string;
                    generator: string;
                    references: {
                        /** Format: uuid */
                        fileId?: string;
                        fileName: string;
                        occurrencePaths: string[][];
                        path: string;
                    }[];
                    rows: {
                        cadLine?: string;
                        /** @enum {string} */
                        class: "external" | "library" | "local";
                        itemName?: string;
                        itemNumber?: string;
                        label: string;
                        name: string;
                        occurrencePaths: string[][];
                        parentRowKey?: string | null;
                        properties?: {
                            [key: string]: string;
                        };
                        quantity: number;
                        rowKey: string;
                        unit?: string;
                    }[];
                    /** @constant */
                    schemaVersion: 2;
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            /** Format: uuid */
                            fileId: string;
                            snapshot: {
                                cadSystem: string;
                                generator: string;
                                references: {
                                    /** Format: uuid */
                                    fileId?: string;
                                    fileName: string;
                                    occurrencePaths: string[][];
                                    path: string;
                                }[];
                                rows: {
                                    cadLine?: string;
                                    /** @enum {string} */
                                    class: "external" | "library" | "local";
                                    itemName?: string;
                                    itemNumber?: string;
                                    label: string;
                                    name: string;
                                    occurrencePaths: string[][];
                                    parentRowKey?: string | null;
                                    properties?: {
                                        [key: string]: string;
                                    };
                                    quantity: number;
                                    rowKey: string;
                                    unit?: string;
                                }[];
                                /** @constant */
                                schemaVersion: 2;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1FilesByFileIdThumbnail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1FilesByFileIdVersions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1FilesByFileIdVersionsByVersionDownload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
                version: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1FilesByFileIdWatermark: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                fileId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @default #dc2626 */
                    color?: string;
                    /** @default 0.25 */
                    opacity?: number;
                    /**
                     * @default diagonal
                     * @enum {string}
                     */
                    position?: "diagonal" | "top-banner" | "bottom-banner";
                    reason?: string;
                    subtext?: string | null;
                    text: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1Health: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ImportDocuments: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    /** @default false */
                    bypassBranchProtection?: boolean;
                    /** Format: uuid */
                    designId: string;
                    /** @default false */
                    importAsReleased?: boolean;
                    rows: {
                        attributes?: {
                            [key: string]: unknown;
                        };
                        description?: string;
                        /** @enum {string} */
                        docType?: "Specification" | "Drawing" | "Procedure" | "Manual" | "Report" | "Other";
                        fileName?: string;
                        itemNumber?: string;
                        mimeType?: string;
                        name: string;
                        /** @default - */
                        revision?: string;
                    }[];
                };
            };
        };
        responses: {
            /** @description Import queued */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            /** Format: uuid */
                            jobId: string;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ImportIssues: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    programId?: string;
                    rows: {
                        attributes?: {
                            [key: string]: unknown;
                        };
                        /** @enum {string} */
                        category?: "Design" | "Manufacturing" | "Quality" | "Customer" | "Safety" | "Other";
                        description?: string;
                        itemNumber?: string;
                        name: string;
                        /** @enum {string} */
                        priority?: "Critical" | "High" | "Medium" | "Low";
                        reportedDate?: string;
                        resolution?: string;
                        rootCause?: string;
                        /** @enum {string} */
                        severity?: "Critical" | "High" | "Medium" | "Low";
                    }[];
                };
            };
        };
        responses: {
            /** @description Import queued */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            /** Format: uuid */
                            jobId: string;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ImportParts: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    bomRelationships?: {
                        childItemNumber: string;
                        findNumber?: number;
                        /** @description Product variants: `color=black; display=yes,no` */
                        option?: string;
                        parentItemNumber: string;
                        /** @default 1 */
                        quantity?: number;
                        referenceDesignator?: string;
                        /** @description Execution of the target Part revision, e.g. `MK2` */
                        targetMakeCode?: string;
                    }[];
                    /** Format: uuid */
                    branchId?: string;
                    /** @default false */
                    bypassBranchProtection?: boolean;
                    /** Format: uuid */
                    designId: string;
                    /** @default false */
                    importAsReleased?: boolean;
                    rows: {
                        attributes?: {
                            [key: string]: unknown;
                        };
                        cost?: string;
                        costCurrency?: string;
                        description?: string;
                        itemNumber?: string;
                        leadTimeDays?: number;
                        material?: string;
                        name: string;
                        /** @enum {string} */
                        partType?: "Manufacture" | "Purchase" | "Software" | "Phantom";
                        /** @default - */
                        revision?: string;
                        weight?: string;
                        weightUnit?: string;
                    }[];
                };
            };
        };
        responses: {
            /** @description Import queued */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            /** Format: uuid */
                            jobId: string;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ImportRequirements: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    /** @default false */
                    bypassBranchProtection?: boolean;
                    /** Format: uuid */
                    designId: string;
                    /** @default false */
                    importAsReleased?: boolean;
                    rows: {
                        acceptanceCriteria?: string;
                        attributes?: {
                            [key: string]: unknown;
                        };
                        category?: string;
                        description?: string;
                        itemNumber?: string;
                        name: string;
                        parentItemNumber?: string;
                        /** @enum {string} */
                        priority?: "MustHave" | "ShouldHave" | "CouldHave" | "WontHave";
                        /** @default - */
                        revision?: string;
                        source?: string;
                        /** @enum {string} */
                        type?: "Functional" | "Non-Functional" | "Performance" | "Security" | "Usability" | "Business";
                        /** @enum {string} */
                        verificationMethod?: "Analysis" | "Inspection" | "Demonstration" | "Test" | "Documentation";
                    }[];
                };
            };
        };
        responses: {
            /** @description Import queued */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            /** Format: uuid */
                            jobId: string;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ImportTemplatesDocuments: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ImportTemplatesIssues: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ImportTemplatesParts: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ImportTemplatesRequirements: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1InterfacesById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1InterfacesById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    commitMessage?: string;
                    description?: string | null;
                    interfaceKind?: ("power" | "data" | "mechanical" | "fluid" | "thermal" | "other") | null;
                    name?: string | null;
                    state?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1InterfacesById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1IssuesById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1IssuesById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    affectedItemIds?: string[];
                    assignedTo?: string | null;
                    attributes?: {
                        [key: string]: unknown;
                    };
                    category?: ("Design" | "Manufacturing" | "Quality" | "Customer" | "Safety" | "Other") | null;
                    commitMessage?: string;
                    description?: string | null;
                    designIds?: string[];
                    name?: string | null;
                    priority?: ("Critical" | "High" | "Medium" | "Low") | null;
                    programId?: string | null;
                    reportedBy?: string | null;
                    reportedDate?: string | null;
                    resolution?: string | null;
                    resolvedDate?: string | null;
                    rootCause?: string | null;
                    severity?: ("Critical" | "High" | "Medium" | "Low") | null;
                    state?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1IssuesById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1Items: {
        parameters: {
            query?: {
                designId?: string;
                programId?: string;
                branch?: string;
                commit?: string;
                tag?: string;
                itemType?: string;
                state?: string;
                search?: string;
                globalSearch?: string;
                includeDeleted?: string;
                limit?: string;
                offset?: string;
                sortField?: string;
                sortDirection?: string;
                columnFilters?: string;
                includeCounts?: string;
                countStates?: string;
                includeFileSummary?: "true" | "false";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            /** @description The version context the items were resolved at. With `designId` only. */
                            context?: string;
                            /** @description Items per state named in `countStates`, with `includeCounts=true`. */
                            counts?: {
                                [key: string]: number;
                            };
                            /** @description With `includeFileSummary=true`: one entry per listed item, keyed by item id. */
                            fileSummary?: {
                                [key: string]: {
                                    /** @description Files per category; every category is present, zero when absent. A file with no category counts toward `total` only. */
                                    byCategory: {
                                        analysis: number;
                                        cad_model: number;
                                        drawing: number;
                                        other: number;
                                        reference: number;
                                        specification: number;
                                    };
                                    /** @description Files per extension, lowercased and without the dot (`pdf`, `step`, `stp`); only extensions present appear. A file with no extension counts toward `total` only. */
                                    byExtension: {
                                        [key: string]: number;
                                    };
                                    /** @description Files `GET /api/v1/items/{itemId}/files` lists for this item in the same version context, each counted once at its latest version. */
                                    total: number;
                                };
                            };
                            items: ({
                                /** Format: uuid */
                                id: string;
                                itemNumber: string;
                                itemType: string;
                                /** Format: uuid */
                                masterId: string;
                                revision: string;
                                state: string;
                            } & {
                                [key: string]: unknown;
                            })[];
                            total: number;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1Items: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    /**
                     * Format: uuid
                     * @description Create the item on this ECO branch instead of directly on main. Omitting it writes to main, which branch protection allows only before the design has released.
                     */
                    branchId?: string;
                    /** @description Message for the commit the branch write produces. Ignored without `branchId`. Defaults to "Created <itemType> <itemNumber>". */
                    commitMessage?: string;
                    cost?: string;
                    /** @default USD */
                    costCurrency?: string;
                    description?: string;
                    /** Format: uuid */
                    designId: string;
                    itemNumber?: string;
                    /** @constant */
                    itemType: "Part";
                    leadTimeDays?: number;
                    makes?: {
                        /** @default true */
                        active?: boolean;
                        code: string;
                        /** @default  */
                        name?: string;
                        selections: {
                            [key: string]: string;
                        };
                    }[] | null;
                    material?: string;
                    name?: string;
                    optionModel?: {
                        constraints?: {
                            /** @default  */
                            message?: string;
                            require: {
                                all: {
                                    family: string;
                                    values: string[];
                                }[];
                            };
                            when: {
                                all: {
                                    family: string;
                                    values: string[];
                                }[];
                            };
                        }[];
                        /** @default [] */
                        families?: {
                            code: string;
                            name: string;
                            /** @default true */
                            required?: boolean;
                            values: {
                                code: string;
                                label: string;
                            }[];
                        }[];
                    } | null;
                    /** @enum {string} */
                    partType?: "Manufacture" | "Purchase" | "Software" | "Phantom";
                    productFamilyCode?: string | null;
                    revision?: string;
                    state?: string;
                    /** @enum {string} */
                    trackingMode?: "none" | "lot" | "serial";
                    /** Format: uuid */
                    usageOf?: string;
                    variantCode?: string | null;
                    weight?: string;
                    /** @default kg */
                    weightUnit?: string;
                } | {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    /**
                     * Format: uuid
                     * @description Create the item on this ECO branch instead of directly on main. Omitting it writes to main, which branch protection allows only before the design has released.
                     */
                    branchId?: string;
                    /** @description Message for the commit the branch write produces. Ignored without `branchId`. Defaults to "Created <itemType> <itemNumber>". */
                    commitMessage?: string;
                    description?: string;
                    /** Format: uuid */
                    designId: string;
                    /** Format: uuid */
                    fileId?: string;
                    fileName?: string;
                    fileSize?: number;
                    itemNumber?: string;
                    /** @constant */
                    itemType: "Document";
                    mimeType?: string;
                    name?: string;
                    revision?: string;
                    state?: string;
                    storagePath?: string;
                    /** Format: uuid */
                    usageOf?: string;
                } | {
                    actualHours?: string;
                    /** Format: uuid */
                    assignee?: string;
                    attributes?: {
                        [key: string]: unknown;
                    };
                    /**
                     * Format: uuid
                     * @description Create the item on this ECO branch instead of directly on main. Omitting it writes to main, which branch protection allows only before the design has released.
                     */
                    branchId?: string;
                    /** @description Message for the commit the branch write produces. Ignored without `branchId`. Defaults to "Created <itemType> <itemNumber>". */
                    commitMessage?: string;
                    description?: string;
                    /** Format: uuid */
                    designId?: string;
                    dueDate?: (string) | null;
                    estimatedHours?: string;
                    itemNumber?: string;
                    /** @constant */
                    itemType: "Task";
                    name?: string;
                    /** Format: uuid */
                    parentTaskId?: string;
                    /**
                     * @default Medium
                     * @enum {string}
                     */
                    priority?: "Low" | "Medium" | "High" | "Critical";
                    /** Format: uuid */
                    programId?: string;
                    revision?: string;
                    state?: string;
                    tags?: string[];
                    /** Format: uuid */
                    usageOf?: string;
                } | {
                    affectedItemIds?: string[];
                    /** Format: uuid */
                    assignedTo?: string;
                    attributes?: {
                        [key: string]: unknown;
                    };
                    /**
                     * Format: uuid
                     * @description Create the item on this ECO branch instead of directly on main. Omitting it writes to main, which branch protection allows only before the design has released.
                     */
                    branchId?: string;
                    /** @enum {string} */
                    category?: "Design" | "Manufacturing" | "Quality" | "Customer" | "Safety" | "Other";
                    /** @description Message for the commit the branch write produces. Ignored without `branchId`. Defaults to "Created <itemType> <itemNumber>". */
                    commitMessage?: string;
                    description?: string;
                    /** Format: uuid */
                    designId?: string;
                    designIds?: string[];
                    itemNumber?: string;
                    /** @constant */
                    itemType: "Issue";
                    name?: string;
                    /**
                     * @default Medium
                     * @enum {string}
                     */
                    priority?: "Critical" | "High" | "Medium" | "Low";
                    /** Format: uuid */
                    programId?: string;
                    /** Format: uuid */
                    reportedBy?: string;
                    reportedDate?: (string) | null;
                    resolution?: string;
                    resolvedDate?: (string) | null;
                    revision?: string;
                    rootCause?: string;
                    /**
                     * @default Medium
                     * @enum {string}
                     */
                    severity?: "Critical" | "High" | "Medium" | "Low";
                    state?: string;
                    /** Format: uuid */
                    usageOf?: string;
                } | {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    /**
                     * Format: uuid
                     * @description Create the item on this ECO branch instead of directly on main. Omitting it writes to main, which branch protection allows only before the design has released.
                     */
                    branchId?: string;
                    buildArtifactFileId?: string | null;
                    /** @description Message for the commit the branch write produces. Ignored without `branchId`. Defaults to "Created <itemType> <itemNumber>". */
                    commitMessage?: string;
                    description?: string;
                    /** Format: uuid */
                    designId: string;
                    draftManifestId?: string | null;
                    externalCommitSha?: string | null;
                    externalRef?: string | null;
                    externalRepositoryUrl?: string | null;
                    itemNumber?: string;
                    /** @constant */
                    itemType: "Software";
                    manifestId?: string | null;
                    name?: string;
                    revision?: string;
                    /** @enum {string} */
                    softwareType?: "firmware" | "application" | "library" | "configuration" | "fpga";
                    /**
                     * @default internal
                     * @enum {string}
                     */
                    sourceMode?: "internal" | "external";
                    state?: string;
                    targetHardware?: string;
                    toolchain?: string;
                    /** Format: uuid */
                    usageOf?: string;
                    version?: string;
                } | {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    /**
                     * Format: uuid
                     * @description Create the item on this ECO branch instead of directly on main. Omitting it writes to main, which branch protection allows only before the design has released.
                     */
                    branchId?: string;
                    /** @description Message for the commit the branch write produces. Ignored without `branchId`. Defaults to "Created <itemType> <itemNumber>". */
                    commitMessage?: string;
                    description?: string;
                    /** Format: uuid */
                    designId?: string;
                    /** @enum {string} */
                    difficulty?: "Easy" | "Medium" | "Hard";
                    estimatedTime?: number;
                    itemNumber?: string;
                    /** @constant */
                    itemType: "WorkInstruction";
                    name?: string;
                    /** Format: uuid */
                    outputPartId: string;
                    requiredTools?: string;
                    revision?: string;
                    safetyNotes?: string;
                    state?: string;
                    /** Format: uuid */
                    usageOf?: string;
                } | {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    /**
                     * Format: uuid
                     * @description Create the item on this ECO branch instead of directly on main. Omitting it writes to main, which branch protection allows only before the design has released.
                     */
                    branchId?: string;
                    capabilities?: {
                        [key: string]: unknown;
                    };
                    /** @description Message for the commit the branch write produces. Ignored without `branchId`. Defaults to "Created <itemType> <itemNumber>". */
                    commitMessage?: string;
                    /** Format: uuid */
                    designId?: string;
                    itemNumber?: string;
                    /** @constant */
                    itemType: "Tool";
                    location?: string;
                    manufacturer?: string;
                    model?: string;
                    name?: string;
                    notes?: string;
                    revision?: string;
                    state?: string;
                    toolSubtype: string;
                    /** @enum {string} */
                    toolType: "manufacturing" | "quality" | "utility";
                    /** Format: uuid */
                    usageOf?: string;
                } | {
                    /** Format: uuid */
                    asBuiltItemId?: string;
                    attributes?: {
                        [key: string]: unknown;
                    };
                    /**
                     * Format: uuid
                     * @description Create the item on this ECO branch instead of directly on main. Omitting it writes to main, which branch protection allows only before the design has released.
                     */
                    branchId?: string;
                    /** @description Message for the commit the branch write produces. Ignored without `branchId`. Defaults to "Created <itemType> <itemNumber>". */
                    commitMessage?: string;
                    /** Format: uuid */
                    designId?: string;
                    erpRef?: string;
                    /** @enum {string} */
                    instanceKind: "unit" | "lot";
                    itemNumber?: string;
                    /** @constant */
                    itemType: "PhysicalPart";
                    lotNumber?: string;
                    /** Format: uuid */
                    manufacturerPartId?: string;
                    name?: string;
                    notes?: string;
                    /** Format: uuid */
                    partMasterId: string;
                    /** Format: uuid */
                    producingWorkOrderId?: string;
                    revision?: string;
                    serialNumber?: string;
                    state?: string;
                    /** Format: uuid */
                    usageOf?: string;
                } | {
                    /** @default [] */
                    assignedTo?: string[];
                    attributes?: {
                        [key: string]: unknown;
                    };
                    /**
                     * Format: uuid
                     * @description Create the item on this ECO branch instead of directly on main. Omitting it writes to main, which branch protection allows only before the design has released.
                     */
                    branchId?: string;
                    /** @description Message for the commit the branch write produces. Ignored without `branchId`. Defaults to "Created <itemType> <itemNumber>". */
                    commitMessage?: string;
                    completedAt?: (string) | null;
                    customerOrder?: string | null;
                    /** Format: uuid */
                    designId?: string;
                    dueDate?: (string) | null;
                    itemNumber?: string;
                    /** @constant */
                    itemType: "WorkOrder";
                    name?: string;
                    notes?: string | null;
                    partId?: string | null;
                    /**
                     * @default Normal
                     * @enum {string}
                     */
                    priority?: "Low" | "Normal" | "High" | "Urgent";
                    programId?: string | null;
                    /** @default 1 */
                    quantity?: number;
                    /** @default 0 */
                    quantityCompleted?: number;
                    /** @default false */
                    requiresSignOff?: boolean;
                    revision?: string;
                    state?: string;
                    /** Format: uuid */
                    usageOf?: string;
                } | {
                    acceptanceCriteria?: string;
                    attributes?: {
                        [key: string]: unknown;
                    };
                    /**
                     * Format: uuid
                     * @description Create the item on this ECO branch instead of directly on main. Omitting it writes to main, which branch protection allows only before the design has released.
                     */
                    branchId?: string;
                    category?: string;
                    /** @description Message for the commit the branch write produces. Ignored without `branchId`. Defaults to "Created <itemType> <itemNumber>". */
                    commitMessage?: string;
                    description?: string;
                    /** Format: uuid */
                    designId: string;
                    itemNumber?: string;
                    /** @constant */
                    itemType: "Requirement";
                    name?: string;
                    /** Format: uuid */
                    parentRequirementId?: string;
                    /** @enum {string} */
                    priority?: "MustHave" | "ShouldHave" | "CouldHave" | "WontHave";
                    revision?: string;
                    source?: string;
                    state?: string;
                    /** @enum {string} */
                    type?: "Functional" | "Non-Functional" | "Performance" | "Security" | "Usability" | "Business";
                    /** Format: uuid */
                    usageOf?: string;
                    /** @enum {string} */
                    verificationMethod?: "Analysis" | "Inspection" | "Demonstration" | "Test" | "Documentation";
                } | {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    /**
                     * Format: uuid
                     * @description Create the item on this ECO branch instead of directly on main. Omitting it writes to main, which branch protection allows only before the design has released.
                     */
                    branchId?: string;
                    /** @description Message for the commit the branch write produces. Ignored without `branchId`. Defaults to "Created <itemType> <itemNumber>". */
                    commitMessage?: string;
                    /** Format: uuid */
                    designId: string;
                    entryCriteria?: string;
                    environment?: string;
                    exitCriteria?: string;
                    itemNumber?: string;
                    /** @constant */
                    itemType: "TestPlan";
                    name?: string;
                    revision?: string;
                    scope?: string;
                    state?: string;
                    /** Format: uuid */
                    usageOf?: string;
                } | {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    /**
                     * Format: uuid
                     * @description Create the item on this ECO branch instead of directly on main. Omitting it writes to main, which branch protection allows only before the design has released.
                     */
                    branchId?: string;
                    /** @description Message for the commit the branch write produces. Ignored without `branchId`. Defaults to "Created <itemType> <itemNumber>". */
                    commitMessage?: string;
                    /** Format: uuid */
                    designId: string;
                    environment?: string;
                    /** @enum {string} */
                    executionStatus?: "NotRun" | "Passed" | "Failed" | "Blocked";
                    itemNumber?: string;
                    /** @constant */
                    itemType: "TestCase";
                    lastExecutedAt?: string | null;
                    /** Format: uuid */
                    lastExecutedBy?: string;
                    name?: string;
                    preconditions?: string;
                    revision?: string;
                    state?: string;
                    steps?: {
                        action: string;
                        expectedResult: string;
                        stepNumber: number;
                    }[];
                    /** Format: uuid */
                    testPlanId?: string;
                    /** @enum {string} */
                    testType?: "Unit" | "Integration" | "System" | "Acceptance";
                    /** Format: uuid */
                    usageOf?: string;
                } | {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    /**
                     * Format: uuid
                     * @description Create the item on this ECO branch instead of directly on main. Omitting it writes to main, which branch protection allows only before the design has released.
                     */
                    branchId?: string;
                    /** @description Message for the commit the branch write produces. Ignored without `branchId`. Defaults to "Created <itemType> <itemNumber>". */
                    commitMessage?: string;
                    description?: string;
                    /** Format: uuid */
                    designId: string;
                    /** @enum {string} */
                    elementKind?: "system" | "segment" | "subsystem" | "module";
                    itemNumber?: string;
                    /** @constant */
                    itemType: "SystemElement";
                    name?: string;
                    ports?: {
                        description?: string;
                        /** @enum {string} */
                        direction: "in" | "out" | "inout";
                        /** Format: uuid */
                        id: string;
                        name: string;
                    }[];
                    revision?: string;
                    state?: string;
                    /** Format: uuid */
                    usageOf?: string;
                } | {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    /**
                     * Format: uuid
                     * @description Create the item on this ECO branch instead of directly on main. Omitting it writes to main, which branch protection allows only before the design has released.
                     */
                    branchId?: string;
                    /** @description Message for the commit the branch write produces. Ignored without `branchId`. Defaults to "Created <itemType> <itemNumber>". */
                    commitMessage?: string;
                    description?: string;
                    /** Format: uuid */
                    designId: string;
                    /** @enum {string} */
                    interfaceKind?: "power" | "data" | "mechanical" | "fluid" | "thermal" | "other";
                    itemNumber?: string;
                    /** @constant */
                    itemType: "Interface";
                    name?: string;
                    revision?: string;
                    state?: string;
                    /** Format: uuid */
                    usageOf?: string;
                };
            };
        };
        responses: {
            /** @description The created item. `commit` is present only for a branch write. */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            commit?: {
                                /** Format: uuid */
                                id: string;
                                message: string;
                            } & {
                                [key: string]: unknown;
                            };
                            item: {
                                /** Format: uuid */
                                id: string;
                                itemNumber: string;
                                itemType: string;
                                /** Format: uuid */
                                masterId: string;
                                revision: string;
                                state: string;
                            } & {
                                [key: string]: unknown;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsBatchCheckin: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId: string;
                    itemIds: string[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsBatchCheckout: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId: string;
                    itemIds: string[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsBatchCreate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @default false */
                    bypassBranchProtection?: boolean;
                    items: {
                        data: {
                            [key: string]: unknown;
                        };
                        /** @enum {string} */
                        itemType: "Part" | "Document" | "Task" | "ChangeOrder" | "Requirement";
                    }[];
                };
            };
        };
        responses: {
            /** @description Batch queued */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            /** Format: uuid */
                            jobId: string;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsBatchDelete: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId: string;
                    commitMessage?: string;
                    itemIds: string[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsBatchUpdate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    commitMessage?: string;
                    items: {
                        data: {
                            [key: string]: unknown;
                        };
                        /** Format: uuid */
                        id: string;
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByFilenameByFilename: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                filename: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsEnrich: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    images?: {
                        data: string;
                        /** @enum {string} */
                        mediaType: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
                    }[];
                    /** @enum {string} */
                    itemType: "Part" | "Tool";
                    /** Format: uri */
                    url?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsEnrichFromUrl: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    images?: {
                        data: string;
                        /** @enum {string} */
                        mediaType: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
                    }[];
                    /** @enum {string} */
                    itemType: "Part" | "Tool";
                    /** Format: uri */
                    url?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsSearch: {
        parameters: {
            query?: {
                q?: string;
                itemType?: string;
                types?: string;
                query?: string;
                state?: string;
                limit?: number;
                offset?: number;
                designScope?: "current" | "all" | "library";
                contextDesignId?: string;
                designIds?: string;
                branchId?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1ItemsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1ItemsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByIdAtContext: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByIdAvailableContexts: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsByIdCancelCheckout: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsByIdCheckin: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByIdCheckout: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsByIdCheckout: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1ItemsByIdCheckout: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByIdEditContext: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByIdGraph: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByIdHistory: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsByIdImpactAnalysis: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    changeType: "revision" | "obsolescence" | "bom_removal" | "specification_change";
                    /** @enum {string} */
                    direction: "upstream" | "downstream" | "both";
                    /**
                     * @default [
                     *       "requirements",
                     *       "engineering",
                     *       "manufacturing",
                     *       "validation"
                     *     ]
                     */
                    includeDomains?: ("requirements" | "engineering" | "manufacturing" | "validation")[];
                    /** @default 5 */
                    maxDepth?: number;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsByIdLock: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    force?: boolean;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByIdLockStatus: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsByIdMoveDesign: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    childPolicy: "refuse" | "detach";
                    /** @enum {string} */
                    partType?: "Manufacture" | "Purchase" | "Software" | "Phantom";
                    /** Format: uuid */
                    targetDesignId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByIdRelationships: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsByIdRelationships: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    findNumber?: number;
                    /** @description Free-form JSON object. Keys the server maintains (`affirmed`, a trace link's affirmation) are not writable: a value sent under one is ignored and the stored one kept. */
                    metadata?: {
                        [key: string]: unknown;
                    };
                    /** @description Product variants: the option selections that admit this BOM line. Omit or null for a fixed line. */
                    option?: {
                        all: {
                            family: string;
                            values: string[];
                        }[];
                    } | null;
                    /** @description Stored as text, so a string arrives verbatim — BOM quantities are not all integers. */
                    quantity?: number | string;
                    referenceDesignator?: string;
                    /** @description e.g. `BOM`, `Document`, `Satisfies`, `Consumes` */
                    relationshipType: string;
                    /** Format: uuid */
                    targetId: string;
                    /** @description Active execution of the target Part revision, e.g. `MK2`. */
                    targetMakeCode?: string | null;
                };
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            success: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByIdSatisfiedRequirements: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsByIdSyncProperties: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    properties: {
                        [key: string]: unknown;
                    };
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByIdThumbnail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsByIdTransition: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    comments?: string;
                    toState?: string;
                    toStateId?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByIdTransitions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsByIdUnlock: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    force?: boolean;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByIdWhereUsed: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByItemIdCadFiles: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                itemId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByItemIdFiles: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                itemId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByItemIdFilesPrimary: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                itemId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1ItemsByItemIdFilesPrimary: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                itemId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /**
                     * Format: uuid
                     * @description A file already uploaded to this item. Must belong to it.
                     */
                    fileId: string;
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            /** Format: uuid */
                            fileId: string;
                            message: string;
                            success: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByItemIdFilesThumbnail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                itemId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1ItemsByItemIdFilesThumbnail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                itemId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /**
                     * Format: uuid
                     * @description A file already uploaded to this item. Must belong to it.
                     */
                    fileId: string;
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            /** Format: uuid */
                            fileId: string;
                            message: string;
                            success: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1ItemsByItemIdFilesThumbnail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                itemId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ItemsByItemIdFilesUpload: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                itemId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": {
                    /**
                     * Format: uuid
                     * @description Attach the files in this ECO branch’s version context. Omitted, they attach on main.
                     */
                    branchId?: string;
                    /**
                     * Format: binary
                     * @description First file. Repeat as file1, file2, …
                     */
                    file0?: string;
                    /** @description JSON OptionApplicability for `file0`; omit for a common file. Repeat for file1, file2, … */
                    file0_applicability?: string;
                    /**
                     * Format: uuid
                     * @description The file `file0` was derived from, recorded with its version. Any version of a file of the same item, on main or on the branch being uploaded to. Repeat for file1, file2, …
                     */
                    file0_derivativeSourceFileId?: string;
                    /** @description Description stored against `file0`. */
                    file0_description?: string;
                    /**
                     * @description `true` designates `file0` as the item thumbnail.
                     * @enum {string}
                     */
                    file0_isThumbnail?: "true" | "false";
                } & {
                    [key: string]: string;
                };
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            count: number;
                            files: ({
                                applicability: {
                                    any: {
                                        all: {
                                            family: string;
                                            values: string[];
                                        }[];
                                    }[];
                                } | null;
                                branchId: string | null;
                                /** @description SHA-256 of the stored bytes */
                                fileHash: string;
                                fileName: string;
                                fileSize: number;
                                fileVersion: number;
                                /** Format: uuid */
                                id: string;
                                isItemThumbnail: boolean;
                                isPrimaryModel: boolean | null;
                                /** Format: uuid */
                                itemId: string;
                                mimeType: string;
                                originalFileName: string;
                            } & {
                                [key: string]: unknown;
                            })[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ItemsByItemIdModelVersions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                itemId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            versions: {
                                branch: {
                                    branchType: string;
                                    changeOrderItemId: string | null;
                                    changeOrderNumber: string | null;
                                    /** Format: uuid */
                                    id: string;
                                    name: string;
                                } | null;
                                file: {
                                    fileName: string;
                                    fileSize: number;
                                    fileType: string;
                                    hasColors: boolean;
                                    /** Format: uuid */
                                    id: string;
                                    isPrimaryModel: boolean;
                                    /** @enum {string} */
                                    source: "direct" | "cad_doc";
                                    /** Format: uuid */
                                    sourceItemId: string;
                                    sourceItemNumber: string | null;
                                    uploadedAt: string;
                                } | null;
                                files: {
                                    fileName: string;
                                    fileSize: number;
                                    fileType: string;
                                    hasColors: boolean;
                                    /** Format: uuid */
                                    id: string;
                                    isPrimaryModel: boolean;
                                    /** @enum {string} */
                                    source: "direct" | "cad_doc";
                                    /** Format: uuid */
                                    sourceItemId: string;
                                    sourceItemNumber: string | null;
                                    uploadedAt: string;
                                }[];
                                /** Format: uuid */
                                itemId: string;
                                key: string;
                                /** @enum {string} */
                                kind: "current" | "branch" | "historical";
                                modifiedAt: string;
                                revision: string;
                                state: string;
                            }[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1JobsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1Lifecycles: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1Lifecycles: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    applicableItemTypes?: string[];
                    changeActionMappings?: {
                        obsolete?: {
                            assignsRevision: boolean;
                            fromState: string;
                            toState: string;
                        };
                        promote?: {
                            assignsRevision: boolean;
                            fromState: string;
                            resetRevision?: boolean;
                            toState: string;
                        };
                        release?: {
                            assignsRevision: boolean;
                            fromState: string;
                            toState: string;
                        };
                        revise?: {
                            /** @constant */
                            assignsRevision: true;
                            fromState: string;
                            newVersionState: string;
                            oldVersionState: string;
                        };
                    };
                    description?: string;
                    drivers?: string[];
                    isActive?: boolean;
                    /** @enum {string} */
                    lifecycleType?: "Free" | "Driven" | "Driving";
                    name: string;
                    phases?: {
                        color?: string;
                        id: string;
                        name: string;
                        order: number;
                        resetRevisionOnEntry?: boolean;
                        revisionScheme?: {
                            /** @constant */
                            type: "alpha";
                            uppercase?: boolean;
                        } | {
                            startAt?: number;
                            /** @constant */
                            type: "numeric";
                        } | {
                            prefix: string;
                            startAt?: number;
                            /** @constant */
                            type: "prefixed-numeric";
                        } | {
                            /** @constant */
                            type: "none";
                        };
                    }[];
                    revisionScheme?: {
                        /** @constant */
                        type: "alpha";
                        uppercase?: boolean;
                    } | {
                        startAt?: number;
                        /** @constant */
                        type: "numeric";
                    } | {
                        prefix: string;
                        startAt?: number;
                        /** @constant */
                        type: "prefixed-numeric";
                    } | {
                        /** @constant */
                        type: "none";
                    };
                    states?: {
                        color?: string;
                        description?: string;
                        /** @enum {string} */
                        finalKind?: "release" | "cancel" | "complete";
                        id: string;
                        instructions?: string;
                        isFinal?: boolean;
                        isInitial?: boolean;
                        name: string;
                        phaseId?: string;
                        position?: {
                            x: number;
                            y: number;
                        };
                    }[];
                    transitions?: {
                        actions?: ({
                            config: {
                                recipients: {
                                    id: string;
                                    /** @enum {string} */
                                    type: "user" | "role";
                                }[];
                                /** @constant */
                                templateId: "workflow_transition";
                            };
                            /** @enum {string} */
                            executeOn: "before" | "after";
                            id: string;
                            name: string;
                            /** @constant */
                            type: "send_notification";
                        } | {
                            config: {
                                fieldName: string;
                                value: string | number | boolean;
                            };
                            /** @enum {string} */
                            executeOn: "before" | "after";
                            id: string;
                            name: string;
                            /** @constant */
                            type: "update_field";
                        })[];
                        approvalRequirement?: {
                            requiredCount: number;
                        };
                        description?: string;
                        fromStateId: string;
                        guards?: ({
                            config: {
                                fieldName: string;
                                /** @enum {string} */
                                operator: "equals" | "not_equals" | "contains" | "is_empty" | "is_not_empty" | "greater_than" | "less_than" | "greater_or_equal" | "less_or_equal";
                                value?: string | number | boolean;
                            };
                            errorMessage?: string;
                            id: string;
                            name: string;
                            /** @constant */
                            type: "field_value";
                        } | {
                            config: {
                                requireAll?: boolean;
                                requiredRoles: string[];
                            };
                            errorMessage?: string;
                            id: string;
                            name: string;
                            /** @constant */
                            type: "user_role";
                        })[];
                        id: string;
                        labelPosition?: {
                            x: number;
                            y: number;
                        };
                        name: string;
                        toStateId: string;
                    }[];
                    /** @enum {string} */
                    workflowType?: "strict" | "flexible";
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1LifecyclesByItemTypeByItemType: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                itemType: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1LifecyclesById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1LifecyclesById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    applicableItemTypes?: string[];
                    changeActionMappings?: {
                        obsolete?: {
                            assignsRevision: boolean;
                            fromState: string;
                            toState: string;
                        };
                        promote?: {
                            assignsRevision: boolean;
                            fromState: string;
                            resetRevision?: boolean;
                            toState: string;
                        };
                        release?: {
                            assignsRevision: boolean;
                            fromState: string;
                            toState: string;
                        };
                        revise?: {
                            /** @constant */
                            assignsRevision: true;
                            fromState: string;
                            newVersionState: string;
                            oldVersionState: string;
                        };
                    };
                    description?: string;
                    drivers?: string[];
                    isActive?: boolean;
                    /** @enum {string} */
                    lifecycleType?: "Free" | "Driven" | "Driving";
                    name?: string;
                    phases?: {
                        color?: string;
                        id: string;
                        name: string;
                        order: number;
                        resetRevisionOnEntry?: boolean;
                        revisionScheme?: {
                            /** @constant */
                            type: "alpha";
                            uppercase?: boolean;
                        } | {
                            startAt?: number;
                            /** @constant */
                            type: "numeric";
                        } | {
                            prefix: string;
                            startAt?: number;
                            /** @constant */
                            type: "prefixed-numeric";
                        } | {
                            /** @constant */
                            type: "none";
                        };
                    }[];
                    revisionScheme?: {
                        /** @constant */
                        type: "alpha";
                        uppercase?: boolean;
                    } | {
                        startAt?: number;
                        /** @constant */
                        type: "numeric";
                    } | {
                        prefix: string;
                        startAt?: number;
                        /** @constant */
                        type: "prefixed-numeric";
                    } | {
                        /** @constant */
                        type: "none";
                    };
                    states?: {
                        color?: string;
                        description?: string;
                        /** @enum {string} */
                        finalKind?: "release" | "cancel" | "complete";
                        id: string;
                        instructions?: string;
                        isFinal?: boolean;
                        isInitial?: boolean;
                        name: string;
                        phaseId?: string;
                        position?: {
                            x: number;
                            y: number;
                        };
                    }[];
                    transitions?: {
                        actions?: ({
                            config: {
                                recipients: {
                                    id: string;
                                    /** @enum {string} */
                                    type: "user" | "role";
                                }[];
                                /** @constant */
                                templateId: "workflow_transition";
                            };
                            /** @enum {string} */
                            executeOn: "before" | "after";
                            id: string;
                            name: string;
                            /** @constant */
                            type: "send_notification";
                        } | {
                            config: {
                                fieldName: string;
                                value: string | number | boolean;
                            };
                            /** @enum {string} */
                            executeOn: "before" | "after";
                            id: string;
                            name: string;
                            /** @constant */
                            type: "update_field";
                        })[];
                        approvalRequirement?: {
                            requiredCount: number;
                        };
                        description?: string;
                        fromStateId: string;
                        guards?: ({
                            config: {
                                fieldName: string;
                                /** @enum {string} */
                                operator: "equals" | "not_equals" | "contains" | "is_empty" | "is_not_empty" | "greater_than" | "less_than" | "greater_or_equal" | "less_or_equal";
                                value?: string | number | boolean;
                            };
                            errorMessage?: string;
                            id: string;
                            name: string;
                            /** @constant */
                            type: "field_value";
                        } | {
                            config: {
                                requireAll?: boolean;
                                requiredRoles: string[];
                            };
                            errorMessage?: string;
                            id: string;
                            name: string;
                            /** @constant */
                            type: "user_role";
                        })[];
                        id: string;
                        labelPosition?: {
                            x: number;
                            y: number;
                        };
                        name: string;
                        toStateId: string;
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1LifecyclesById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1LifecyclesByIdApprovers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1LifecyclesByIdStatesByStateIdApprovers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stateId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1LifecyclesByIdStatesByStateIdApprovers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stateId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    approvers: {
                        /** Format: uuid */
                        id: string;
                        /** @default true */
                        isRequired?: boolean;
                        /** @enum {string} */
                        type: "user" | "role";
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1LifecyclesByIdStatesByStateIdApprovers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stateId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    id: string;
                    /** @default true */
                    isRequired?: boolean;
                    /** @enum {string} */
                    type: "user" | "role";
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1LifecyclesByIdStatesByStateIdApproversByApproverId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stateId: string;
                approverId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    patchApiV1LifecyclesByIdStatesByStateIdApproversByApproverId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stateId: string;
                approverId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    isRequired: boolean;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1LifecyclesByIdValidate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ManufacturerParts: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ManufacturerParts: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uri */
                    datasheetUrl?: string;
                    description?: string;
                    manufacturer: string;
                    mpn: string;
                    notes?: string;
                    specs?: {
                        [key: string]: unknown;
                    };
                    supplierLinks?: {
                        leadTimeDays?: number;
                        price?: number;
                        sku?: string;
                        supplier: string;
                        /** Format: uri */
                        url?: string;
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1ManufacturerPartsMappingsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    patchApiV1ManufacturerPartsMappingsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    isPreferred?: boolean;
                    notes?: string | null;
                    /** @enum {string} */
                    qualificationStatus?: "proposed" | "approved" | "obsolete";
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ManufacturerPartsPartByMasterId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                masterId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ManufacturerPartsPartByMasterId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                masterId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    isPreferred?: boolean;
                    manufacturerPart?: {
                        /** Format: uri */
                        datasheetUrl?: string;
                        description?: string;
                        manufacturer: string;
                        mpn: string;
                        notes?: string;
                        specs?: {
                            [key: string]: unknown;
                        };
                        supplierLinks?: {
                            leadTimeDays?: number;
                            price?: number;
                            sku?: string;
                            supplier: string;
                            /** Format: uri */
                            url?: string;
                        }[];
                    };
                    /** Format: uuid */
                    manufacturerPartId?: string;
                    notes?: string;
                    /** @enum {string} */
                    qualificationStatus?: "proposed" | "approved" | "obsolete";
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ManufacturerPartsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1ManufacturerPartsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uri */
                    datasheetUrl?: string;
                    description?: string;
                    manufacturer?: string;
                    mpn?: string;
                    notes?: string;
                    specs?: {
                        [key: string]: unknown;
                    };
                    supplierLinks?: {
                        leadTimeDays?: number;
                        price?: number;
                        sku?: string;
                        supplier: string;
                        /** Format: uri */
                        url?: string;
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1ManufacturerPartsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1Mbom: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    code: string;
                    configuration?: {
                        makeCode?: string;
                        /** Format: uuid */
                        rootItemId: string;
                        selections?: {
                            [key: string]: string;
                        };
                    };
                    /** @default true */
                    copyBomStructure?: boolean;
                    description?: string;
                    /** @default true */
                    linkToSource?: boolean;
                    name: string;
                    /** @default true */
                    renumberItems?: boolean;
                    /** Format: uuid */
                    rootItemId?: string;
                    /** Format: uuid */
                    sourceDesignId: string;
                    /** Format: uuid */
                    sourceTagId?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1MbomByDesignIdUpstreamChanges: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                designId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1MbomByDesignIdUpstreamChangesByIdReview: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                designId: string;
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    action: "accept" | "reject" | "defer";
                    createMco?: boolean;
                    notes?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1PartsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            part: {
                                /** Format: uuid */
                                id: string;
                                name: string | null;
                                partType: string | null;
                            } & {
                                [key: string]: unknown;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1PartsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    commitMessage?: string;
                    cost?: string | null;
                    costCurrency?: string | null;
                    description?: string | null;
                    leadTimeDays?: number | null;
                    makes?: {
                        /** @default true */
                        active?: boolean;
                        code: string;
                        /** @default  */
                        name?: string;
                        selections: {
                            [key: string]: string;
                        };
                    }[] | null;
                    material?: string | null;
                    name?: string | null;
                    optionModel?: {
                        constraints?: {
                            /** @default  */
                            message?: string;
                            require: {
                                all: {
                                    family: string;
                                    values: string[];
                                }[];
                            };
                            when: {
                                all: {
                                    family: string;
                                    values: string[];
                                }[];
                            };
                        }[];
                        /** @default [] */
                        families?: {
                            code: string;
                            name: string;
                            /** @default true */
                            required?: boolean;
                            values: {
                                code: string;
                                label: string;
                            }[];
                        }[];
                    } | null;
                    partType?: ("Manufacture" | "Purchase" | "Software" | "Phantom") | null;
                    productFamilyCode?: string | null;
                    state?: string;
                    /** @enum {string} */
                    trackingMode?: "none" | "lot" | "serial";
                    variantCode?: string | null;
                    weight?: string | null;
                    weightUnit?: string | null;
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            part: {
                                /** Format: uuid */
                                id: string;
                                name: string | null;
                                partType: string | null;
                            } & {
                                [key: string]: unknown;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1PartsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            success: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1PartsByIdGenerateCad: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @constant */
                    method: "parametric";
                    parameters: {
                        [key: string]: number;
                    };
                    template: string;
                    /** @enum {string} */
                    units?: "mm" | "in";
                } | {
                    /** @constant */
                    method: "freecad";
                    parameters?: {
                        [key: string]: number;
                    };
                    template?: string;
                    /** @enum {string} */
                    units?: "mm" | "in";
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1PartsByIdGenerateCadAssess: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1PartsByIdGenerateCadConvert: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    vaultFileId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1PartsByIdResolvableAttributes: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1PartsByIdValidate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    testCaseIds: string[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1PartsByIdValidate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1PartsByIdValidatingTests: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1PartsByIdVariantsLint: {
        parameters: {
            query?: {
                branchId?: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            findings: {
                                code: string;
                                family?: string;
                                fileId?: string;
                                makeCode?: string;
                                message: string;
                                relationshipId?: string;
                                /** @enum {string} */
                                severity: "error" | "warning";
                                value?: string;
                            }[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1PartsByIdVariantsResolve: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    /** @description A named execution on the part */
                    makeCode?: string;
                    selections?: {
                        [key: string]: string;
                    };
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            children: unknown[];
                            droppedLines: number;
                            findings: {
                                itemNumber: string;
                                message: string;
                            }[];
                            root: {
                                designation: string;
                                itemId: string;
                                itemNumber: string;
                                makeCode: string | null;
                                name: string | null;
                                revision: string;
                            };
                            selections: {
                                [key: string]: string;
                            };
                            validation: {
                                errors: {
                                    family?: string;
                                    message: string;
                                    /** @enum {string} */
                                    severity: "error" | "warning";
                                }[];
                                valid: boolean;
                                warnings: {
                                    family?: string;
                                    message: string;
                                    /** @enum {string} */
                                    severity: "error" | "warning";
                                }[];
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1PartsByIdVariantsValidate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @description Option family code → value code */
                    selections: {
                        [key: string]: string;
                    };
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            errors: {
                                family?: string;
                                message: string;
                                /** @enum {string} */
                                severity: "error" | "warning";
                            }[];
                            valid: boolean;
                            warnings: {
                                family?: string;
                                message: string;
                                /** @enum {string} */
                                severity: "error" | "warning";
                            }[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1PartsByIdWorkInstructions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1PhysicalParts: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1PhysicalPartsRecall: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1PhysicalPartsRegister: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    erpRef?: string;
                    lotNumber?: string;
                    /** Format: uuid */
                    manufacturerPartId?: string;
                    notes?: string;
                    /** Format: uuid */
                    partMasterId: string;
                    serialNumber?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1PhysicalPartsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    patchApiV1PhysicalPartsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    erpRef?: string | null;
                    manufacturerPartId?: string | null;
                    name?: string;
                    notes?: string | null;
                    state?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1PhysicalPartsByIdAsBuiltComparison: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1PhysicalPartsByIdEvidence: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1PhysicalPartsByIdEvidence: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    note?: string;
                    /** Format: uuid */
                    requirementId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1PhysicalPartsByIdEvidenceByEdgeId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                edgeId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1PhysicalPartsByIdGenealogy: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1Programs: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1Programs: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    code: string;
                    contractNumber?: string;
                    customer?: string;
                    description?: string;
                    name: string;
                    settings?: {
                        approvalWorkflow?: string[];
                        /** @enum {string} */
                        branchProtectionScope?: "design" | "released-items";
                        changeOrderNumberFormat?: string;
                    };
                    startDate?: string | null;
                    /** @enum {string} */
                    status?: "Active" | "On Hold" | "Completed" | "Cancelled";
                    targetEndDate?: string | null;
                };
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            program: {
                                code: string;
                                /** Format: uuid */
                                id: string;
                                name: string;
                            } & {
                                [key: string]: unknown;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ProgramsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1ProgramsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    code?: string;
                    contractNumber?: string;
                    customer?: string;
                    description?: string;
                    name?: string;
                    settings?: {
                        approvalWorkflow?: string[];
                        /** @enum {string} */
                        branchProtectionScope?: "design" | "released-items";
                        changeOrderNumberFormat?: string;
                    };
                    startDate?: string | null;
                    /** @enum {string} */
                    status?: "Active" | "On Hold" | "Completed" | "Cancelled";
                    targetEndDate?: string | null;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1ProgramsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ProgramsByIdGraph: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            availableItemTypes: {
                                count: number;
                                itemType: string;
                            }[];
                            edges: {
                                data: {
                                    [key: string]: unknown;
                                };
                                id: string;
                                label: string;
                                source: string;
                                target: string;
                            }[];
                            nodes: {
                                data: {
                                    [key: string]: unknown;
                                };
                                id: string;
                                position: {
                                    x: number;
                                    y: number;
                                };
                                type: string;
                            }[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ProgramsByIdHistoryGraph: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ProgramsByIdMembers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ProgramsByIdMembers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    role: "admin" | "lead" | "engineer" | "viewer";
                    /** Format: uuid */
                    userId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1ProgramsByIdMembersByUserId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                userId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    canApproveEco?: boolean;
                    canCreateEco?: boolean;
                    canManageDesigns?: boolean;
                    /** @enum {string} */
                    role?: "admin" | "lead" | "engineer" | "viewer";
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1ProgramsByIdMembersByUserId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                userId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ProgramsByIdRequirementsRollup: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            designs: {
                                allocated: number;
                                designCode: string;
                                /** Format: uuid */
                                designId: string;
                                designName: string;
                                designType: string;
                                gaps: {
                                    not_allocated: number;
                                    not_satisfied: number;
                                    not_verified: number;
                                };
                                satisfied: number;
                                suspect: number;
                                total: number;
                                verified: number;
                            }[];
                            openGaps: {
                                designCode: string;
                                /** Format: uuid */
                                designId: string;
                                /** @enum {string} */
                                gapType: "not_allocated" | "not_satisfied" | "not_verified";
                                itemNumber: string;
                                name: string | null;
                                priority: string | null;
                                /** Format: uuid */
                                requirementId: string;
                            }[];
                            openGapsTotal: number;
                            /** Format: uuid */
                            programId: string;
                            totals: {
                                allocated: number;
                                gaps: {
                                    not_allocated: number;
                                    not_satisfied: number;
                                    not_verified: number;
                                };
                                satisfied: number;
                                suspect: number;
                                total: number;
                                verified: number;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1Relationships: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1RelationshipsAffirm: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    relationshipIds: string[];
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            affirmed: number;
                            results: {
                                /** @enum {string} */
                                outcome: "affirmed" | "not_found" | "forbidden" | "not_suspectable";
                                reasons?: ("source_revised" | "target_revised")[];
                                /** Format: uuid */
                                relationshipId: string;
                                suspect?: boolean;
                            }[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1RelationshipsBatchCreate: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    relationships: {
                        findNumber?: number;
                        /** @description Free-form JSON object. Keys the server maintains (`affirmed`, a trace link's affirmation) are not writable: a value sent under one is ignored and the stored one kept. */
                        metadata?: {
                            [key: string]: unknown;
                        };
                        option?: {
                            all: {
                                family: string;
                                values: string[];
                            }[];
                        } | null;
                        quantity?: number | string;
                        referenceDesignator?: string;
                        /** @description e.g. `BOM`, `Document`, `Satisfies`, `Consumes` */
                        relationshipType: string;
                        /** Format: uuid */
                        sourceId: string;
                        /** Format: uuid */
                        targetId: string;
                        /** @description Active execution of the target Part revision, e.g. `MK2`. */
                        targetMakeCode?: string | null;
                    }[];
                    /** @description Clear the existing edges of every source that has a line in this batch before inserting. Without it, an edge already stored is counted in `skipped` and left alone. */
                    replaceExisting?: boolean;
                };
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            created: number;
                            errors: {
                                error: string;
                                relationship: {
                                    [key: string]: unknown;
                                };
                            }[];
                            skipped: number;
                        };
                    };
                };
            };
            /** @description Some lines created, others rejected */
            207: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            created: number;
                            errors: {
                                error: string;
                                relationship: {
                                    [key: string]: unknown;
                                };
                            }[];
                            skipped: number;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1RelationshipsByRelationshipId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                relationshipId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    findNumber?: number | null;
                    /** @description Replaces the edge's caller-owned metadata keys as a whole; null clears them. Server-maintained keys (`affirmed`) are kept either way. */
                    metadata?: {
                        [key: string]: unknown;
                    } | null;
                    /** @description Product variants: null makes the line fixed again. */
                    option?: {
                        all: {
                            family: string;
                            values: string[];
                        }[];
                    } | null;
                    quantity?: (number | string) | null;
                    referenceDesignator?: string | null;
                    /** @description Active execution of the target Part revision; null clears it. */
                    targetMakeCode?: string | null;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1RelationshipsByRelationshipId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                relationshipId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1RelationshipsByRelationshipIdAffirm: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                relationshipId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            reasons: ("source_revised" | "target_revised")[];
                            /** Format: uuid */
                            relationshipId: string;
                            suspect: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1Reports: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1Reports: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    columns: {
                        displayOrder: number;
                        fieldPath: string;
                        formatType?: ("text" | "number" | "currency" | "date" | "datetime" | "boolean" | "email" | "url" | "percentage") | null;
                        /** Format: uuid */
                        id?: string;
                        /** @default true */
                        isVisible?: boolean;
                        label: string;
                        /** Format: uuid */
                        reportId?: string;
                        width?: number | null;
                    }[];
                    config?: {
                        [key: string]: unknown;
                    } | null;
                    description?: string | null;
                    /** @default [] */
                    filters?: {
                        displayOrder: number;
                        fieldPath: string;
                        /** Format: uuid */
                        id?: string;
                        /** @enum {string} */
                        operator: "eq" | "ne" | "gt" | "lt" | "gte" | "lte" | "like" | "not_like" | "in" | "not_in" | "is_null" | "is_not_null" | "starts_with" | "ends_with" | "between";
                        /** Format: uuid */
                        reportId?: string;
                        value?: string | null;
                        value2?: string | null;
                    }[];
                    /** Format: uuid */
                    id?: string;
                    /** @default false */
                    isPublic?: boolean;
                    itemType: string;
                    name: string;
                    sharedWithRoles?: string[] | null;
                    sharedWithUsers?: string[] | null;
                    /** @default [] */
                    sorts?: {
                        /** @enum {string} */
                        direction: "asc" | "desc";
                        fieldPath: string;
                        /** Format: uuid */
                        id?: string;
                        priority: number;
                        /** Format: uuid */
                        reportId?: string;
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ReportsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1ReportsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    columns?: {
                        displayOrder: number;
                        fieldPath: string;
                        formatType?: ("text" | "number" | "currency" | "date" | "datetime" | "boolean" | "email" | "url" | "percentage") | null;
                        /** Format: uuid */
                        id?: string;
                        /** @default true */
                        isVisible?: boolean;
                        label: string;
                        /** Format: uuid */
                        reportId?: string;
                        width?: number | null;
                    }[];
                    config?: {
                        [key: string]: unknown;
                    } | null;
                    description?: string | null;
                    /** @default [] */
                    filters?: {
                        displayOrder: number;
                        fieldPath: string;
                        /** Format: uuid */
                        id?: string;
                        /** @enum {string} */
                        operator: "eq" | "ne" | "gt" | "lt" | "gte" | "lte" | "like" | "not_like" | "in" | "not_in" | "is_null" | "is_not_null" | "starts_with" | "ends_with" | "between";
                        /** Format: uuid */
                        reportId?: string;
                        value?: string | null;
                        value2?: string | null;
                    }[];
                    /** Format: uuid */
                    id?: string;
                    /** @default false */
                    isPublic?: boolean;
                    itemType?: string;
                    name?: string;
                    sharedWithRoles?: string[] | null;
                    sharedWithUsers?: string[] | null;
                    /** @default [] */
                    sorts?: {
                        /** @enum {string} */
                        direction: "asc" | "desc";
                        fieldPath: string;
                        /** Format: uuid */
                        id?: string;
                        priority: number;
                        /** Format: uuid */
                        reportId?: string;
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1ReportsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ReportsByIdExecute: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @default 100 */
                    limit?: number;
                    /** @default 0 */
                    offset?: number;
                    runtimeFilters?: {
                        fieldPath: string;
                        /** @enum {string} */
                        operator: "eq" | "ne" | "gt" | "lt" | "gte" | "lte" | "like" | "not_like" | "in" | "not_in" | "is_null" | "is_not_null" | "starts_with" | "ends_with" | "between";
                        value?: string;
                        value2?: string;
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ReportsByIdExport: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @default 100 */
                    limit?: number;
                    /** @default 0 */
                    offset?: number;
                    runtimeFilters?: {
                        fieldPath: string;
                        /** @enum {string} */
                        operator: "eq" | "ne" | "gt" | "lt" | "gte" | "lte" | "like" | "not_like" | "in" | "not_in" | "is_null" | "is_not_null" | "starts_with" | "ends_with" | "between";
                        value?: string;
                        value2?: string;
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1RequirementsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1RequirementsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    acceptanceCriteria?: string | null;
                    attributes?: {
                        [key: string]: unknown;
                    };
                    category?: string | null;
                    commitMessage?: string;
                    description?: string | null;
                    name?: string | null;
                    priority?: ("MustHave" | "ShouldHave" | "CouldHave" | "WontHave") | null;
                    requirementType?: string | null;
                    source?: string | null;
                    state?: string;
                    type?: string | null;
                    verificationMethod?: ("Analysis" | "Inspection" | "Demonstration" | "Test" | "Documentation") | null;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1RequirementsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1RequirementsByIdAllocate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            items: {
                                /** Format: uuid */
                                id: string;
                                itemNumber: string;
                                itemType: string;
                                name: string | null;
                                /** Format: uuid */
                                relationshipId: string;
                                revision: string;
                                state: string;
                            }[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1RequirementsByIdAllocate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    itemIds: string[];
                };
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            success: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1RequirementsByIdAllocate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    /** Format: uuid */
                    itemId: string;
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            success: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1RequirementsByIdDerive: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1RequirementsByIdDerive: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    acceptanceCriteria?: string;
                    /** Format: uuid */
                    branchId?: string;
                    category?: string;
                    commitMessage?: string;
                    description?: string;
                    name: string;
                    /** @enum {string} */
                    priority?: "MustHave" | "ShouldHave" | "CouldHave" | "WontHave";
                    source?: string;
                    /** @enum {string} */
                    type?: "Functional" | "Non-Functional" | "Performance" | "Security" | "Usability" | "Business";
                    /** @enum {string} */
                    verificationMethod?: "Analysis" | "Inspection" | "Demonstration" | "Test" | "Documentation";
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1RequirementsByIdParent: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1RequirementsByIdSatisfy: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1RequirementsByIdSatisfy: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    itemIds: string[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1RequirementsByIdSatisfy: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    /** Format: uuid */
                    itemId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1RequirementsByIdVerify: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    testCaseIds: string[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1RequirementsByIdVerify: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1RequirementsByIdVerifyingTests: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1RequirementsByIdWaive: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    note: string;
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            /** @constant */
                            verificationStatus: "Waived";
                            verificationWaiver: {
                                note: string;
                                waivedAt: string;
                                waivedBy: string | null;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1RequirementsByIdWaive: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            verificationStatus: string;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1Roles: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1SetupComplete: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1SetupProgress: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    ai: boolean;
                    dismissedAt: string | null;
                    orgInfo: boolean;
                    programs: boolean;
                    users: boolean;
                } & {
                    [key: string]: boolean;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1SetupSeedCatalog: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1SetupSkip: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1SetupStatus: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1SoftwareById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1SoftwareById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    buildArtifactFileId?: string | null;
                    commitMessage?: string;
                    description?: string | null;
                    externalCommitSha?: string | null;
                    externalRef?: string | null;
                    externalRepositoryUrl?: string | null;
                    name?: string | null;
                    softwareType?: ("firmware" | "application" | "library" | "configuration" | "fpga") | null;
                    /** @enum {string} */
                    sourceMode?: "internal" | "external";
                    state?: string;
                    targetHardware?: string | null;
                    toolchain?: string | null;
                    version?: string | null;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1SoftwareById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1SoftwareByIdBlobByHash: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                hash: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1SoftwareByIdCommit: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    message: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1SoftwareByIdDiff: {
        parameters: {
            query: {
                fromItemId: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1SoftwareByIdDraftDiscard: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1SoftwareByIdFile: {
        parameters: {
            query: {
                branchId?: string;
                commitId?: string;
                tagId?: string;
                path: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1SoftwareByIdFile: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    content: string;
                    /** @enum {string} */
                    encoding?: "utf8" | "base64";
                    path: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1SoftwareByIdFile: {
        parameters: {
            query: {
                path: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1SoftwareByIdFileRename: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    fromPath: string;
                    toPath: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1SoftwareByIdFiles: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1SoftwareByIdTree: {
        parameters: {
            query?: {
                branchId?: string;
                commitId?: string;
                tagId?: string;
                draft?: "true" | "false";
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            draftManifestId: string | null;
                            entries: {
                                hash: string;
                                path: string;
                                size: number;
                            }[];
                            fileCount: number;
                            isDraft: boolean;
                            itemId: string;
                            manifestId: string | null;
                            revision: string;
                            totalSize: number;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1SoftwareByIdVersions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1SysmlProjects: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1SysmlProjectsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1SysmlProjectsByIdBranchesByBidElements: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                bid: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    "@id": string;
                    "@type": string;
                } & {
                    [key: string]: unknown;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1SysmlProjectsByIdCommits: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1SysmlProjectsByIdCommitsByCidElements: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                cid: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1SystemElementsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1SystemElementsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    commitMessage?: string;
                    description?: string | null;
                    elementKind?: ("system" | "segment" | "subsystem" | "module") | null;
                    name?: string | null;
                    ports?: {
                        description?: string;
                        /** @enum {string} */
                        direction: "in" | "out" | "inout";
                        /** Format: uuid */
                        id: string;
                        name: string;
                    }[] | null;
                    state?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1SystemElementsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1SystemElementsByIdAllocatedRequirements: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            items: {
                                /** Format: uuid */
                                id: string;
                                itemNumber: string;
                                itemType: string;
                                name: string | null;
                                /** Format: uuid */
                                relationshipId: string;
                                revision: string;
                                state: string;
                                suspect: boolean;
                                suspectReasons: ("source_revised" | "target_revised")[];
                            }[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1SystemElementsByIdChildren: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            items: {
                                elementKind: string | null;
                                /** Format: uuid */
                                id: string;
                                itemNumber: string;
                                /** Format: uuid */
                                masterId: string;
                                name: string | null;
                                /** Format: uuid */
                                relationshipId: string;
                                revision: string;
                                state: string;
                            }[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1SystemElementsByIdChildren: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    itemIds: string[];
                };
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            success: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1SystemElementsByIdChildren: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    /** Format: uuid */
                    itemId: string;
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            success: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1SystemElementsByIdParent: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            item: {
                                elementKind: string | null;
                                /** Format: uuid */
                                id: string;
                                itemNumber: string;
                                /** Format: uuid */
                                masterId: string;
                                name: string | null;
                                /** Format: uuid */
                                relationshipId: string;
                                revision: string;
                                state: string;
                            } | null;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1SystemElementsByIdPorts: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    description?: string;
                    /** @enum {string} */
                    direction: "in" | "out" | "inout";
                    name: string;
                };
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            port: {
                                description?: string;
                                /** @enum {string} */
                                direction: "in" | "out" | "inout";
                                /** Format: uuid */
                                id: string;
                                name: string;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1SystemElementsByIdPortsByPortId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                portId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    description?: string;
                    /** @enum {string} */
                    direction?: "in" | "out" | "inout";
                    name?: string;
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            port: {
                                description?: string;
                                /** @enum {string} */
                                direction: "in" | "out" | "inout";
                                /** Format: uuid */
                                id: string;
                                name: string;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1SystemElementsByIdPortsByPortId: {
        parameters: {
            query?: {
                branchId?: string;
            };
            header?: never;
            path: {
                id: string;
                portId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            success: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1SystemElementsByIdRealizedBy: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            items: {
                                /** Format: uuid */
                                id: string;
                                itemNumber: string;
                                itemType: string;
                                name: string | null;
                                /** Format: uuid */
                                relationshipId: string;
                                revision: string;
                                state: string;
                                suspect: boolean;
                                suspectReasons: ("source_revised" | "target_revised")[];
                            }[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1SystemElementsByIdRealizedBy: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    itemIds: string[];
                };
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            success: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1SystemElementsByIdRealizedBy: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    branchId?: string;
                    /** Format: uuid */
                    itemId: string;
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            success: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1TagsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1TagsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1TasksById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1TasksById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    actualHours?: (number | string) | null;
                    assignee?: string | null;
                    attributes?: {
                        [key: string]: unknown;
                    };
                    commitMessage?: string;
                    description?: string | null;
                    dueDate?: string | null;
                    estimatedHours?: (number | string) | null;
                    name?: string | null;
                    priority?: ("Low" | "Medium" | "High" | "Critical") | null;
                    state?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1TasksById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1TestCasesByIdExecute: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    actualResults?: string;
                    duration?: number;
                    environment?: string;
                    notes?: string;
                    /** @enum {string} */
                    status: "Passed" | "Failed" | "Blocked";
                };
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            execution: {
                                actualResults: string | null;
                                duration: number | null;
                                environment: string | null;
                                /** Format: date-time */
                                executedAt: string;
                                /** Format: uuid */
                                executorId: string;
                                executorName: string;
                                /** Format: uuid */
                                id: string;
                                notes: string | null;
                                status: string;
                                /** Format: uuid */
                                testCaseId: string;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1TestCasesByIdExecutions: {
        parameters: {
            query?: {
                limit?: number;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            executions: {
                                actualResults: string | null;
                                duration: number | null;
                                environment: string | null;
                                /** Format: date-time */
                                executedAt: string;
                                /** Format: uuid */
                                executorId: string;
                                executorName: string;
                                /** Format: uuid */
                                id: string;
                                notes: string | null;
                                status: string;
                                /** Format: uuid */
                                testCaseId: string;
                            }[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1TestPlansByIdTestCases: {
        parameters: {
            query?: {
                branch?: string;
            };
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            testCases: {
                                executionStatus: string | null;
                                /** Format: uuid */
                                id: string;
                                itemNumber: string;
                                lastExecutedAt: string | null;
                                name: string | null;
                                state: string;
                                testType: string | null;
                            }[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ThreadByItemId: {
        parameters: {
            query?: {
                domains?: string;
                upstreamDepth?: number;
                downstreamDepth?: number;
                bomDepth?: number;
                physicalDepth?: number;
            };
            header?: never;
            path: {
                itemId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1ThreadByItemIdCompare: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                itemId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    afterContext: {
                        /** Format: uuid */
                        designId: string;
                        /** @constant */
                        type: "released";
                    } | {
                        /** Format: uuid */
                        branchId: string;
                        /** @constant */
                        type: "branch";
                    } | {
                        /** Format: uuid */
                        commitId: string;
                        /** @constant */
                        type: "commit";
                    } | {
                        /** Format: uuid */
                        tagId: string;
                        /** @constant */
                        type: "tag";
                    };
                    beforeContext: {
                        /** Format: uuid */
                        designId: string;
                        /** @constant */
                        type: "released";
                    } | {
                        /** Format: uuid */
                        branchId: string;
                        /** @constant */
                        type: "branch";
                    } | {
                        /** Format: uuid */
                        commitId: string;
                        /** @constant */
                        type: "commit";
                    } | {
                        /** Format: uuid */
                        tagId: string;
                        /** @constant */
                        type: "tag";
                    };
                    /** @default 3 */
                    bomDepth?: number;
                    /**
                     * @default [
                     *       "requirements",
                     *       "engineering",
                     *       "manufacturing",
                     *       "validation"
                     *     ]
                     */
                    domains?: ("requirements" | "engineering" | "manufacturing" | "validation" | "physical")[];
                    /** @default 5 */
                    downstreamDepth?: number;
                    /** @default true */
                    includeFieldChanges?: boolean;
                    /** @default 5 */
                    upstreamDepth?: number;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ThreadByItemIdComparisonTargets: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                itemId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1ToolsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1ToolsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    capabilities?: {
                        [key: string]: unknown;
                    } | null;
                    commitMessage?: string;
                    location?: string | null;
                    manufacturer?: string | null;
                    model?: string | null;
                    name?: string | null;
                    notes?: string | null;
                    state?: string;
                    toolSubtype?: string | null;
                    toolType?: string | null;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1ToolsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1Users: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1Users: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @default true */
                    active?: boolean;
                    /** Format: email */
                    email: string;
                    name: string;
                    password: string;
                    /**
                     * @default local
                     * @enum {string}
                     */
                    provider?: "local" | "azure" | "google" | "github";
                    providerId?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1UsersById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1UsersById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @description Not accepted here. Account status is changed with POST /users/:id/activate, which revokes the sessions of an account it deactivates and is gated on users:manage. */
                    active?: unknown;
                    /** Format: email */
                    email?: string;
                    name?: string;
                    /** @enum {string} */
                    provider?: "local" | "azure" | "google" | "github";
                    providerId?: string | null;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1UsersById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1UsersByIdActivate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    active: boolean;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1UsersByIdPassword: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    currentPassword: string;
                    password: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1UsersByIdResetPassword: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    password: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1UsersByIdRoles: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1UsersByIdRoles: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    roleIds: string[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1Webhooks: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            subscriptions: {
                                consecutiveFailures: number;
                                createdAt: string;
                                createdFromSeq: number;
                                disabledAt: string | null;
                                disabledReason: string | null;
                                enabled: boolean;
                                eventTypes: string[];
                                /** Format: uuid */
                                id: string;
                                lastFailureAt: string | null;
                                lastSuccessAt: string | null;
                                name: string;
                                programId: string | null;
                                rotatedAt: string | null;
                                secretPrefix: string | null;
                                targetUrl: string;
                                updatedAt: string;
                            }[];
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1Webhooks: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    allowInsecure?: boolean;
                    eventTypes?: string[];
                    name: string;
                    programId?: string | null;
                    signed?: boolean;
                    targetUrl: string;
                };
            };
        };
        responses: {
            /** @description Success */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            secret: string | null;
                            subscription: {
                                consecutiveFailures: number;
                                createdAt: string;
                                createdFromSeq: number;
                                disabledAt: string | null;
                                disabledReason: string | null;
                                enabled: boolean;
                                eventTypes: string[];
                                /** Format: uuid */
                                id: string;
                                lastFailureAt: string | null;
                                lastSuccessAt: string | null;
                                name: string;
                                programId: string | null;
                                rotatedAt: string | null;
                                secretPrefix: string | null;
                                targetUrl: string;
                                updatedAt: string;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WebhooksById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            subscription: {
                                consecutiveFailures: number;
                                createdAt: string;
                                createdFromSeq: number;
                                disabledAt: string | null;
                                disabledReason: string | null;
                                enabled: boolean;
                                eventTypes: string[];
                                /** Format: uuid */
                                id: string;
                                lastFailureAt: string | null;
                                lastSuccessAt: string | null;
                                name: string;
                                programId: string | null;
                                rotatedAt: string | null;
                                secretPrefix: string | null;
                                targetUrl: string;
                                updatedAt: string;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1WebhooksById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            deleted: boolean;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    patchApiV1WebhooksById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    allowInsecure?: boolean;
                    eventTypes?: string[];
                    name?: string;
                    programId?: string | null;
                    targetUrl?: string;
                };
            };
        };
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            subscription: {
                                consecutiveFailures: number;
                                createdAt: string;
                                createdFromSeq: number;
                                disabledAt: string | null;
                                disabledReason: string | null;
                                enabled: boolean;
                                eventTypes: string[];
                                /** Format: uuid */
                                id: string;
                                lastFailureAt: string | null;
                                lastSuccessAt: string | null;
                                name: string;
                                programId: string | null;
                                rotatedAt: string | null;
                                secretPrefix: string | null;
                                targetUrl: string;
                                updatedAt: string;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WebhooksByIdDeliveries: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            deliveries: {
                                attemptCount: number;
                                createdAt: string;
                                deliveredAt: string | null;
                                error: string | null;
                                /** Format: uuid */
                                eventId: string;
                                eventSeq: number;
                                eventType: string;
                                /** Format: uuid */
                                id: string;
                                nextAttemptAt: string | null;
                                responseSnippet: string | null;
                                responseStatus: number | null;
                                status: string;
                            }[];
                            nextBeforeSeq: number | null;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WebhooksByIdDisable: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            subscription: {
                                consecutiveFailures: number;
                                createdAt: string;
                                createdFromSeq: number;
                                disabledAt: string | null;
                                disabledReason: string | null;
                                enabled: boolean;
                                eventTypes: string[];
                                /** Format: uuid */
                                id: string;
                                lastFailureAt: string | null;
                                lastSuccessAt: string | null;
                                name: string;
                                programId: string | null;
                                rotatedAt: string | null;
                                secretPrefix: string | null;
                                targetUrl: string;
                                updatedAt: string;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WebhooksByIdEnable: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            subscription: {
                                consecutiveFailures: number;
                                createdAt: string;
                                createdFromSeq: number;
                                disabledAt: string | null;
                                disabledReason: string | null;
                                enabled: boolean;
                                eventTypes: string[];
                                /** Format: uuid */
                                id: string;
                                lastFailureAt: string | null;
                                lastSuccessAt: string | null;
                                name: string;
                                programId: string | null;
                                rotatedAt: string | null;
                                secretPrefix: string | null;
                                targetUrl: string;
                                updatedAt: string;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WebhooksByIdRotateSecret: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            secret: string;
                            subscription: {
                                consecutiveFailures: number;
                                createdAt: string;
                                createdFromSeq: number;
                                disabledAt: string | null;
                                disabledReason: string | null;
                                enabled: boolean;
                                eventTypes: string[];
                                /** Format: uuid */
                                id: string;
                                lastFailureAt: string | null;
                                lastSuccessAt: string | null;
                                name: string;
                                programId: string | null;
                                rotatedAt: string | null;
                                secretPrefix: string | null;
                                targetUrl: string;
                                updatedAt: string;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkInstructionsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1WorkInstructionsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    attributes?: {
                        [key: string]: unknown;
                    };
                    commitMessage?: string;
                    description?: string | null;
                    difficulty?: ("Easy" | "Medium" | "Hard") | null;
                    estimatedTime?: number | null;
                    name?: string | null;
                    requiredTools?: string | null;
                    safetyNotes?: string | null;
                    state?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1WorkInstructionsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkInstructionsByIdAlerts: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1WorkInstructionsByIdAlerts: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @enum {string} */
                    action: "acknowledge" | "dismiss";
                    /** Format: uuid */
                    alertId: string;
                    notes?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkInstructionsByIdAlerts: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkInstructionsByIdOperations: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1WorkInstructionsByIdOperations: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    operations: {
                        /** Format: uuid */
                        id: string;
                        orderIndex: number;
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkInstructionsByIdOperations: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    description?: string | null;
                    estimatedTime?: number | null;
                    title: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1WorkInstructionsByIdOperationsByOperationId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                operationId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    description?: string | null;
                    estimatedTime?: number | null;
                    title?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1WorkInstructionsByIdOperationsByOperationId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                operationId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkInstructionsByIdParts: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkInstructionsByIdParts: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    inheritToMBOM?: boolean;
                    /** Format: uuid */
                    partId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1WorkInstructionsByIdParts: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    partId?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    patchApiV1WorkInstructionsByIdParts: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    inheritToMBOM?: boolean;
                    isOutput?: boolean;
                    /** Format: uuid */
                    partId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkInstructionsByIdResolveModels: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            models: {
                                [key: string]: {
                                    /** Format: uuid */
                                    fileId: string;
                                    fileName: string;
                                    fileType: string;
                                } | null;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkInstructionsByIdResolveParametric: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkInstructionsByIdSteps: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1WorkInstructionsByIdSteps: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    steps: {
                        /** Format: uuid */
                        id: string;
                        orderIndex: number;
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkInstructionsByIdSteps: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    content?: {
                        /** @default [] */
                        blocks?: {
                            alt?: string;
                            assembly?: {
                                parts: {
                                    approach?: {
                                        x: number;
                                        y: number;
                                        z: number;
                                    };
                                    distance?: number;
                                    key: string;
                                    name: string;
                                    /** Format: uuid */
                                    partId: string;
                                    /** @enum {string} */
                                    role: "installed" | "adding";
                                    transform: {
                                        rotation: {
                                            x: number;
                                            y: number;
                                            z: number;
                                        };
                                        translation: {
                                            x: number;
                                            y: number;
                                            z: number;
                                        };
                                    };
                                }[];
                            };
                            attributePath?: string;
                            caption?: string;
                            content?: string;
                            fallbackValue?: string;
                            fieldLabel?: string;
                            fieldRequired?: boolean;
                            /** @enum {string} */
                            fieldType?: "text" | "numeric" | "checkbox" | "passFail";
                            fieldValidation?: {
                                max?: number;
                                min?: number;
                                pattern?: string;
                            };
                            /** Format: uuid */
                            fileId?: string;
                            id: string;
                            label?: string;
                            /** Format: uuid */
                            partId?: string;
                            /** @enum {string} */
                            type: "text" | "image" | "parametric" | "dataField" | "assembly";
                            unit?: string;
                        }[];
                    };
                    operationId?: string | null;
                    orderIndex?: number;
                    title?: string | null;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkInstructionsByIdStepsByStepId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stepId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1WorkInstructionsByIdStepsByStepId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stepId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    content?: {
                        /** @default [] */
                        blocks?: {
                            alt?: string;
                            assembly?: {
                                parts: {
                                    approach?: {
                                        x: number;
                                        y: number;
                                        z: number;
                                    };
                                    distance?: number;
                                    key: string;
                                    name: string;
                                    /** Format: uuid */
                                    partId: string;
                                    /** @enum {string} */
                                    role: "installed" | "adding";
                                    transform: {
                                        rotation: {
                                            x: number;
                                            y: number;
                                            z: number;
                                        };
                                        translation: {
                                            x: number;
                                            y: number;
                                            z: number;
                                        };
                                    };
                                }[];
                            };
                            attributePath?: string;
                            caption?: string;
                            content?: string;
                            fallbackValue?: string;
                            fieldLabel?: string;
                            fieldRequired?: boolean;
                            /** @enum {string} */
                            fieldType?: "text" | "numeric" | "checkbox" | "passFail";
                            fieldValidation?: {
                                max?: number;
                                min?: number;
                                pattern?: string;
                            };
                            /** Format: uuid */
                            fileId?: string;
                            id: string;
                            label?: string;
                            /** Format: uuid */
                            partId?: string;
                            /** @enum {string} */
                            type: "text" | "image" | "parametric" | "dataField" | "assembly";
                            unit?: string;
                        }[];
                    };
                    operationId?: string | null;
                    orderIndex?: number;
                    title?: string | null;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1WorkInstructionsByIdStepsByStepId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stepId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkInstructionsByIdUsage: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkOrders: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkOrders: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @default [] */
                    assignedTo?: string[];
                    customerOrder?: string | null;
                    dueDate?: string | null;
                    notes?: string | null;
                    partId?: string | null;
                    /**
                     * @default Normal
                     * @enum {string}
                     */
                    priority?: "Low" | "Normal" | "High" | "Urgent";
                    programId?: string | null;
                    /** @default 1 */
                    quantity?: number;
                    /** @default false */
                    requiresSignOff?: boolean;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkOrdersById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1WorkOrdersById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    assignedTo?: string[];
                    customerOrder?: string | null;
                    dueDate?: string | null;
                    notes?: string | null;
                    partId?: string | null;
                    /** @enum {string} */
                    priority?: "Low" | "Normal" | "High" | "Urgent";
                    programId?: string | null;
                    quantity?: number;
                    quantityCompleted?: number;
                    requiresSignOff?: boolean;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1WorkOrdersById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkOrdersByIdExecutions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkOrdersByIdExecutionsByExecutionId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                executionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1WorkOrdersByIdExecutionsByExecutionId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                executionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    currentStepIndex?: number;
                    stepData?: {
                        blockId: string;
                        value: unknown;
                    };
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkOrdersByIdExecutionsByExecutionIdAbandon: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                executionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    notes?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkOrdersByIdExecutionsByExecutionIdComplete: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                executionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    notes?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkOrdersByIdExecutionsByExecutionIdResubmit: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                executionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkOrdersByIdExecutionsByExecutionIdSignOff: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                executionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkOrdersByIdExecutionsByExecutionIdSignOff: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                executionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    comments?: string;
                    /** @enum {string} */
                    decision: "approved" | "rejected";
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkOrdersByIdInstructions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1WorkOrdersByIdInstructions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    instructions: {
                        /** Format: uuid */
                        id: string;
                        orderIndex: number;
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkOrdersByIdInstructions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    partId?: string | null;
                    perUnit?: boolean;
                    requiredCount?: number;
                    /** Format: uuid */
                    workInstructionId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkOrdersByIdInstructionsPopulate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkOrdersByIdInstructionsByInstructionId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                instructionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1WorkOrdersByIdInstructionsByInstructionId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                instructionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    patchApiV1WorkOrdersByIdInstructionsByInstructionId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                instructionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    requiredCount: number;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkOrdersByIdInstructionsByInstructionIdExecutions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                instructionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkOrdersByIdInstructionsByInstructionIdExecutions: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                instructionId: string;
            };
            cookie?: never;
        };
        requestBody?: {
            content: {
                "application/json": {
                    unitLabel?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkOrdersByIdInstructionsByInstructionIdRefresh: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                instructionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkOrdersByIdInstructionsByInstructionIdResolveModels: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                instructionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            models: {
                                [key: string]: {
                                    /** Format: uuid */
                                    fileId: string;
                                    fileName: string;
                                    fileType: string;
                                } | null;
                            };
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkOrdersByIdInstructionsByInstructionIdResolveParametric: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                instructionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkOrdersByIdInstructionsByInstructionIdSkip: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                instructionId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    reason: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkOrdersByIdInstructionsByInstructionIdUnskip: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                instructionId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkOrdersByIdMaterials: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkOrdersByIdMaterials: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    lotNumber?: string;
                    notes?: string;
                    /** Format: uuid */
                    partMasterId: string;
                    quantity?: number;
                    serialNumber?: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1WorkOrdersByIdMaterialsByEdgeId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                edgeId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkOrdersByIdProduce: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    serialNumbers: string[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkOrdersByIdProduced: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkOrdersByIdQualification: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1WorkOrdersByIdStatus: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    status: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1Workflows: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1Workflows: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    applicableItemTypes?: string[];
                    changeActionMappings?: {
                        obsolete?: {
                            assignsRevision: boolean;
                            fromState: string;
                            toState: string;
                        };
                        promote?: {
                            assignsRevision: boolean;
                            fromState: string;
                            resetRevision?: boolean;
                            toState: string;
                        };
                        release?: {
                            assignsRevision: boolean;
                            fromState: string;
                            toState: string;
                        };
                        revise?: {
                            /** @constant */
                            assignsRevision: true;
                            fromState: string;
                            newVersionState: string;
                            oldVersionState: string;
                        };
                    };
                    description?: string;
                    drivers?: string[];
                    isActive?: boolean;
                    /** @enum {string} */
                    lifecycleType?: "Free" | "Driven" | "Driving";
                    name: string;
                    phases?: {
                        color?: string;
                        id: string;
                        name: string;
                        order: number;
                        resetRevisionOnEntry?: boolean;
                        revisionScheme?: {
                            /** @constant */
                            type: "alpha";
                            uppercase?: boolean;
                        } | {
                            startAt?: number;
                            /** @constant */
                            type: "numeric";
                        } | {
                            prefix: string;
                            startAt?: number;
                            /** @constant */
                            type: "prefixed-numeric";
                        } | {
                            /** @constant */
                            type: "none";
                        };
                    }[];
                    revisionScheme?: {
                        /** @constant */
                        type: "alpha";
                        uppercase?: boolean;
                    } | {
                        startAt?: number;
                        /** @constant */
                        type: "numeric";
                    } | {
                        prefix: string;
                        startAt?: number;
                        /** @constant */
                        type: "prefixed-numeric";
                    } | {
                        /** @constant */
                        type: "none";
                    };
                    states?: {
                        color?: string;
                        description?: string;
                        /** @enum {string} */
                        finalKind?: "release" | "cancel" | "complete";
                        id: string;
                        instructions?: string;
                        isFinal?: boolean;
                        isInitial?: boolean;
                        name: string;
                        phaseId?: string;
                        position?: {
                            x: number;
                            y: number;
                        };
                    }[];
                    transitions?: {
                        actions?: ({
                            config: {
                                recipients: {
                                    id: string;
                                    /** @enum {string} */
                                    type: "user" | "role";
                                }[];
                                /** @constant */
                                templateId: "workflow_transition";
                            };
                            /** @enum {string} */
                            executeOn: "before" | "after";
                            id: string;
                            name: string;
                            /** @constant */
                            type: "send_notification";
                        } | {
                            config: {
                                fieldName: string;
                                value: string | number | boolean;
                            };
                            /** @enum {string} */
                            executeOn: "before" | "after";
                            id: string;
                            name: string;
                            /** @constant */
                            type: "update_field";
                        })[];
                        approvalRequirement?: {
                            requiredCount: number;
                        };
                        description?: string;
                        fromStateId: string;
                        guards?: ({
                            config: {
                                fieldName: string;
                                /** @enum {string} */
                                operator: "equals" | "not_equals" | "contains" | "is_empty" | "is_not_empty" | "greater_than" | "less_than" | "greater_or_equal" | "less_or_equal";
                                value?: string | number | boolean;
                            };
                            errorMessage?: string;
                            id: string;
                            name: string;
                            /** @constant */
                            type: "field_value";
                        } | {
                            config: {
                                requireAll?: boolean;
                                requiredRoles: string[];
                            };
                            errorMessage?: string;
                            id: string;
                            name: string;
                            /** @constant */
                            type: "user_role";
                        })[];
                        id: string;
                        labelPosition?: {
                            x: number;
                            y: number;
                        };
                        name: string;
                        toStateId: string;
                    }[];
                    /** @enum {string} */
                    workflowType?: "strict" | "flexible";
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkflowsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1WorkflowsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    applicableItemTypes?: string[];
                    changeActionMappings?: {
                        obsolete?: {
                            assignsRevision: boolean;
                            fromState: string;
                            toState: string;
                        };
                        promote?: {
                            assignsRevision: boolean;
                            fromState: string;
                            resetRevision?: boolean;
                            toState: string;
                        };
                        release?: {
                            assignsRevision: boolean;
                            fromState: string;
                            toState: string;
                        };
                        revise?: {
                            /** @constant */
                            assignsRevision: true;
                            fromState: string;
                            newVersionState: string;
                            oldVersionState: string;
                        };
                    };
                    description?: string;
                    drivers?: string[];
                    isActive?: boolean;
                    /** @enum {string} */
                    lifecycleType?: "Free" | "Driven" | "Driving";
                    name?: string;
                    phases?: {
                        color?: string;
                        id: string;
                        name: string;
                        order: number;
                        resetRevisionOnEntry?: boolean;
                        revisionScheme?: {
                            /** @constant */
                            type: "alpha";
                            uppercase?: boolean;
                        } | {
                            startAt?: number;
                            /** @constant */
                            type: "numeric";
                        } | {
                            prefix: string;
                            startAt?: number;
                            /** @constant */
                            type: "prefixed-numeric";
                        } | {
                            /** @constant */
                            type: "none";
                        };
                    }[];
                    revisionScheme?: {
                        /** @constant */
                        type: "alpha";
                        uppercase?: boolean;
                    } | {
                        startAt?: number;
                        /** @constant */
                        type: "numeric";
                    } | {
                        prefix: string;
                        startAt?: number;
                        /** @constant */
                        type: "prefixed-numeric";
                    } | {
                        /** @constant */
                        type: "none";
                    };
                    states?: {
                        color?: string;
                        description?: string;
                        /** @enum {string} */
                        finalKind?: "release" | "cancel" | "complete";
                        id: string;
                        instructions?: string;
                        isFinal?: boolean;
                        isInitial?: boolean;
                        name: string;
                        phaseId?: string;
                        position?: {
                            x: number;
                            y: number;
                        };
                    }[];
                    transitions?: {
                        actions?: ({
                            config: {
                                recipients: {
                                    id: string;
                                    /** @enum {string} */
                                    type: "user" | "role";
                                }[];
                                /** @constant */
                                templateId: "workflow_transition";
                            };
                            /** @enum {string} */
                            executeOn: "before" | "after";
                            id: string;
                            name: string;
                            /** @constant */
                            type: "send_notification";
                        } | {
                            config: {
                                fieldName: string;
                                value: string | number | boolean;
                            };
                            /** @enum {string} */
                            executeOn: "before" | "after";
                            id: string;
                            name: string;
                            /** @constant */
                            type: "update_field";
                        })[];
                        approvalRequirement?: {
                            requiredCount: number;
                        };
                        description?: string;
                        fromStateId: string;
                        guards?: ({
                            config: {
                                fieldName: string;
                                /** @enum {string} */
                                operator: "equals" | "not_equals" | "contains" | "is_empty" | "is_not_empty" | "greater_than" | "less_than" | "greater_or_equal" | "less_or_equal";
                                value?: string | number | boolean;
                            };
                            errorMessage?: string;
                            id: string;
                            name: string;
                            /** @constant */
                            type: "field_value";
                        } | {
                            config: {
                                requireAll?: boolean;
                                requiredRoles: string[];
                            };
                            errorMessage?: string;
                            id: string;
                            name: string;
                            /** @constant */
                            type: "user_role";
                        })[];
                        id: string;
                        labelPosition?: {
                            x: number;
                            y: number;
                        };
                        name: string;
                        toStateId: string;
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1WorkflowsById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkflowsByIdApprovers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkflowsByIdStatesByStateIdApprovers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stateId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    putApiV1WorkflowsByIdStatesByStateIdApprovers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stateId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    approvers: {
                        /** Format: uuid */
                        id: string;
                        /** @default true */
                        isRequired?: boolean;
                        /** @enum {string} */
                        type: "user" | "role";
                    }[];
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkflowsByIdStatesByStateIdApprovers: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stateId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    id: string;
                    /** @default true */
                    isRequired?: boolean;
                    /** @enum {string} */
                    type: "user" | "role";
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1WorkflowsByIdStatesByStateIdApproversByApproverId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stateId: string;
                approverId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    patchApiV1WorkflowsByIdStatesByStateIdApproversByApproverId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                stateId: string;
                approverId: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    isRequired: boolean;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkflowsByIdValidate: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1Workspaces: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1Workspaces: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** Format: uuid */
                    designId: string;
                    workspaceName: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkspacesById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Success */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        data: {
                            baseCommitId: string | null;
                            createdAt: string;
                            designCode: string;
                            /** Format: uuid */
                            designId: string;
                            designName: string;
                            headCommitId: string | null;
                            /** Format: uuid */
                            id: string;
                            isArchived: boolean | null;
                            isLocked: boolean | null;
                            itemCount: number;
                            name: string;
                            ownerId: string | null;
                            workspaceOnlyItemCount: number;
                        };
                    };
                };
            };
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1WorkspacesById: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkspacesByIdConvertToChangeOrder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /**
                     * @default ECO
                     * @enum {string}
                     */
                    changeType?: "ECO" | "ECN" | "Deviation" | "MCO" | "XCO";
                    /** @default false */
                    deleteWorkspace?: boolean;
                    ecoDescription?: string;
                    ecoTitle: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkspacesByIdConvertToEco: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /**
                     * @default ECO
                     * @enum {string}
                     */
                    changeType?: "ECO" | "ECN" | "Deviation" | "MCO" | "XCO";
                    /** @default false */
                    deleteWorkspace?: boolean;
                    ecoDescription?: string;
                    ecoTitle: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    getApiV1WorkspacesByIdItems: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    deleteApiV1WorkspacesByIdItemsByMasterId: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
                masterId: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkspacesByIdMergeToChangeOrder: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @default false */
                    deleteWorkspace?: boolean;
                    /** Format: uuid */
                    ecoId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
    postApiV1WorkspacesByIdMergeToEco: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    /** @default false */
                    deleteWorkspace?: boolean;
                    /** Format: uuid */
                    ecoId: string;
                };
            };
        };
        responses: {
            400: components["responses"]["ValidationError"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["ServerError"];
        };
    };
}
