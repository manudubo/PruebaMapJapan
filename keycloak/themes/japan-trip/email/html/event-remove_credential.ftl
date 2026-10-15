<#ftl output_format="HTML">
<#import "template.ftl" as layout>
<@layout.emailLayout preheader=msg("eventRemoveCredentialPreheader") footer="emailFooterNotice">
<@layout.heading>${msg("eventRemoveCredentialTitle")}</@layout.heading>
<@layout.p>${msg("eventRemoveCredentialIntro", event.getDetail("credential_type")!"unknown", event.date, event.ipAddress)}</@layout.p>
<@layout.p>${msg("eventAdvice")}</@layout.p>
</@layout.emailLayout>
