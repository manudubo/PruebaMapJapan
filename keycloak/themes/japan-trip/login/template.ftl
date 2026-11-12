<#import "footer.ftl" as loginFooter>
<#--
  Page shell for every login-theme screen: brand, ONE card, footer links. Derived from the
  `base` theme's template.ftl; differences:
    - the card is the only box (no card inside a card), and the brand sits above it;
    - the page title is always an <h1>, with an optional "subtitle" section under it;
    - the "restart login" username chip is part of the header, not a replacement for the title;
    - "Try another way" is a real submit button (no inline script handler);
    - alerts carry role="alert" and icons from the theme's own set.
-->
<#macro registrationLayout bodyClass="" displayInfo=false displayMessage=true displayRequiredFields=false>
<!DOCTYPE html>
<html class="${properties.kcHtmlClass!}" lang="${lang}"<#if realm.internationalizationEnabled> dir="${(locale.rtl)?then('rtl','ltr')}"</#if>>

<head>
    <meta charset="utf-8">
    <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />

    <#if properties.meta?has_content>
        <#list properties.meta?split(' ') as meta>
            <meta name="${meta?split('==')[0]}" content="${meta?split('==')[1]}"/>
        </#list>
    </#if>
    <meta name="color-scheme" content="light dark">
    <title>${msg("loginTitle",(realm.displayName!''))}</title>
    <link rel="icon" href="${url.resourcesPath}/img/favicon.svg" type="image/svg+xml" />
    <#-- Inter is self-hosted (@font-face at the top of css/login.css, PRIV-01): no request to Google Fonts. -->
    <#if properties.styles?has_content>
        <#list properties.styles?split(' ') as style>
            <link href="${url.resourcesPath}/${style}?v=${properties.jpAssetVersion!}" rel="stylesheet" />
        </#list>
    </#if>
    <#if properties.scripts?has_content>
        <#list properties.scripts?split(' ') as script>
            <script src="${url.resourcesPath}/${script}?v=${properties.jpAssetVersion!}" type="text/javascript" defer></script>
        </#list>
    </#if>
    <#--
      Import map: the theme's ES modules are imported by bare relative path (./passkey-device.js inside
      passkey-first.js), so the browser would request them without ?v= and serve a stale copy from its 30-day
      cache after an edit. Each module listed in theme.properties (jpModules) is mapped to its versioned URL.
      Browsers without import maps (Safari < 16.4, Chrome < 89, Firefox < 108) ignore this and use the plain URLs.
    -->
    <script type="importmap">
        {
            "imports": {
                "rfc4648": "${url.resourcesCommonPath}/vendor/rfc4648/rfc4648.js"<#if properties.jpModules?has_content><#list properties.jpModules?split(' ') as module>,
                "${url.resourcesPath}/${module}": "${url.resourcesPath}/${module}?v=${properties.jpAssetVersion!}"</#list></#if>
            }
        }
    </script>
    <script src="${url.resourcesPath}/js/menu-button-links.js" type="module"></script>
    <#-- Passkey memory and passkey-first sign-in (see the header of the script); inert on pages without a passkey form. -->
    <script src="${url.resourcesPath}/js/passkey-first.js?v=${properties.jpAssetVersion!}" type="module"></script>
    <#if scripts??>
        <#list scripts as script>
            <script src="${script}" type="text/javascript"></script>
        </#list>
    </#if>
    <script type="module">
        import { startSessionPolling } from "${url.resourcesPath}/js/authChecker.js";

        <#-- ?no_esc WHITELIST 1/2 (SEC-11, tests/e2e/idp-theme-escape-static.spec.ts): this is JavaScript inside an inline script element,
             where HTML escaping would turn & into &amp; and break the URL. ?js_string makes it safe in a JS string
             (quotes, backslash, the closing script tag and the HTML comment opener are escaped) and ?no_esc only stops the HTML pass on top. -->
        startSessionPolling(
            "${url.ssoLoginInOtherTabsUrl?js_string?no_esc}"
        );
    </script>
    <script type="module">
        document.addEventListener("click", (event) => {
            const link = event.target.closest("a[data-once-link]");

            if (!link) {
                return;
            }

            if (link.getAttribute("aria-disabled") === "true") {
                event.preventDefault();
                return;
            }

            const { disabledClass } = link.dataset;

            if (disabledClass) {
                link.classList.add(...disabledClass.trim().split(/\s+/));
            }

            link.setAttribute("role", "link");
            link.setAttribute("aria-disabled", "true");
        });
    </script>
    <#if authenticationSession??>
        <script type="module">
            import { checkAuthSession } from "${url.resourcesPath}/js/authChecker.js";

            checkAuthSession(
                "${authenticationSession.authSessionIdHash}"
            );
        </script>
    </#if>
</head>

<body class="${properties.kcBodyClass!}" data-page-id="login-${pageId}" data-realm="${(realm.name)!''}">
<div class="${properties.kcLoginClass!}">
    <div id="kc-header" class="${properties.kcHeaderClass!}">
        <svg class="jp-brand__mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
            <rect width="32" height="32" fill="currentColor"/>
            <path d="M16 6.5c-3.6 0-6.5 2.8-6.5 6.4 0 4.6 6.5 12.6 6.5 12.6s6.5-8 6.5-12.6c0-3.6-2.9-6.4-6.5-6.4zm0 8.7a2.3 2.3 0 1 1 0-4.6 2.3 2.3 0 0 1 0 4.6z" fill="#fff"/>
        </svg>
        <div id="kc-header-wrapper" class="${properties.kcHeaderWrapperClass!}">${realm.displayName!'Japan Trip'}</div>
    </div>

    <main class="${properties.kcFormCardClass!}">
        <header class="${properties.kcFormHeaderClass!}">
            <#-- No language switcher on purpose (KC-I18N-01): the language comes from the browser
                 (Accept-Language), the user's saved locale or ui_locales/kc_locale on the request. -->

            <h1 id="kc-page-title"><#nested "header"></h1>

            <#assign jpSubtitle><#nested "subtitle"></#assign>
            <#if jpSubtitle?markup_string?trim?has_content>
                <p class="jp-subtitle" id="kc-page-subtitle">${jpSubtitle}</p>
            </#if>

            <#if auth?has_content && auth.showUsername() && !auth.showResetCredentials()>
                <#nested "show-username">
                <div id="kc-username" class="jp-user">
                    <span id="kc-attempted-username" class="jp-user__name">${auth.attemptedUsername}</span>
                    <a id="reset-login" class="jp-user__change" href="${url.loginRestartFlowUrl}">${msg("jpNotYou")}</a>
                </div>
            </#if>
        </header>

        <div id="kc-content">
            <div id="kc-content-wrapper">
                <#-- App-initiated actions should not see warning messages about the need to complete the action during login. -->
                <#if displayMessage && message?has_content && (message.type != 'warning' || !isAppInitiatedAction??)>
                    <div class="alert-${message.type} ${properties.kcAlertClass!} jp-alert--${message.type}" role="<#if message.type = 'error' || message.type = 'warning'>alert<#else>status</#if>">
                        <span class="${properties['kcFeedback' + message.type?cap_first + 'Icon']!}" aria-hidden="true"></span>
                        <#-- ?no_esc WHITELIST 2/2 (SEC-11): the one place that keeps kcSanitize + ?no_esc. message.summary is composed by
                             Keycloak (its own bundles, realm localization overrides, params); some of those strings can carry
                             light formatting that the sanitizer keeps, so escaping it would show tags as text. Every other
                             Keycloak string in this theme is plain text and takes the default HTML escape. -->
                        <span class="${properties.kcAlertTitleClass!}">${kcSanitize(message.summary)?no_esc}</span>
                    </div>
                </#if>

                <#if displayRequiredFields>
                    <p class="${properties.kcContentWrapperClass!}"><span aria-hidden="true">*</span> ${msg("requiredFields")}</p>
                </#if>

                <#nested "form">

                <#if auth?has_content && auth.showTryAnotherWayLink()>
                    <form id="kc-select-try-another-way-form" class="jp-try-another" action="${url.loginAction}" method="post">
                        <input type="hidden" name="tryAnotherWay" value="on"/>
                        <button type="submit" id="try-another-way" class="jp-btn jp-btn--secondary jp-btn--block">${msg("doTryAnotherWay")}</button>
                    </form>
                </#if>

                <#nested "socialProviders">

                <#-- The sign-up link is for people who are not identified yet. -->
                <#if displayInfo && !(auth?has_content && auth.showUsername() && !auth.showResetCredentials())>
                    <div id="kc-info" class="${properties.kcSignUpClass!}">
                        <div id="kc-info-wrapper" class="${properties.kcInfoAreaWrapperClass!}">
                            <#nested "info">
                        </div>
                    </div>
                </#if>

                <#-- Passkey steps: "Can't use a passkey? Get a code by email" is part of the card (footer.ftl). -->
                <@loginFooter.recovery/>
            </div>
        </div>
    </main>

    <@loginFooter.content/>
</div>
</body>
</html>
</#macro>
