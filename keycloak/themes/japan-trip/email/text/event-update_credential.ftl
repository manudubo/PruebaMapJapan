<#ftl output_format="plainText">
<#import "template.ftl" as layout>
<@layout.emailLayout title=msg("eventUpdateCredentialTitle") footer="emailFooterNotice">
${msg("eventUpdateCredentialIntro", event.getDetail("credential_type")!"unknown", event.date, event.ipAddress)}

${msg("eventAdvice")}
</@layout.emailLayout>
