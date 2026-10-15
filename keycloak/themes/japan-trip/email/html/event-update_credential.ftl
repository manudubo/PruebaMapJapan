<#ftl output_format="HTML">
<#import "template.ftl" as layout>
<@layout.emailLayout preheader=msg("eventUpdateCredentialPreheader") footer="emailFooterNotice">
<@layout.heading>${msg("eventUpdateCredentialTitle")}</@layout.heading>
<@layout.p>${msg("eventUpdateCredentialIntro", event.getDetail("credential_type")!"unknown", event.date, event.ipAddress)}</@layout.p>
<@layout.p>${msg("eventAdvice")}</@layout.p>
</@layout.emailLayout>
