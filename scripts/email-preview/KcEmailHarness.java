import freemarker.cache.FileTemplateLoader;
import freemarker.ext.beans.BeansWrapperBuilder;
import freemarker.template.Configuration;
import freemarker.template.TemplateExceptionHandler;
import freemarker.template.TemplateMethodModelEx;
import freemarker.template.TemplateModelException;
import freemarker.template.TemplateScalarModel;
import freemarker.template.utility.DeepUnwrap;

import java.io.File;
import java.io.InputStreamReader;
import java.io.Reader;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.text.MessageFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Properties;

/**
 * MAIL-02 preview harness: renders every template of keycloak/themes/<theme>/email (the directory passed as the first argument) with
 * FreeMarker, the engine Keycloak 26.6 uses, and a model that copies what
 * FreeMarkerEmailTemplateProvider hands to the templates (realmName, locale, msg,
 * linkExpirationFormatter, per-mail attributes, event, ...).
 *
 *   java -cp freemarker.jar scripts/email-preview/KcEmailHarness.java THEME_EMAIL_DIR OUT_DIR [--hostile]
 *
 * What it does NOT reproduce: Keycloak's theme-parent fallback for messages (this theme defines
 * every key it uses and a missing key is an error here), the SMTP envelope and the MIME
 * assembly. Real Keycloak output was compared against it (docs/design/EMAIL-TEMPLATES.md).
 *
 * --hostile replaces every user-controlled value (realm/organisation/identity-provider names,
 * first and last name, IP address, new address, credential type, custom message, link) with an
 * HTML/JS payload; the tests assert that none of it survives unescaped.
 *
 * Output per mail and language: NAME.LANG.html, NAME.LANG.txt, plus index.json with the subject.
 */
public class KcEmailHarness {
  static final String PAYLOAD = "<img src=x onerror=alert(1)>\"'&</td><script>alert(2)</script>";

  public static class EventBean {
    private final Date date;
    private final String ipAddress;
    private final Map<String, String> details;
    EventBean(Date date, String ipAddress, Map<String, String> details) {
      this.date = date;
      this.ipAddress = ipAddress;
      this.details = details;
    }
    public Date getDate() { return date; }
    public String getIpAddress() { return ipAddress; }
    public String getDetail(String key) { return details.get(key); }
  }

  /** Keycloak's MessageFormatterMethod: key + arguments, java.text.MessageFormat in the mail's locale. */
  static class Msg implements TemplateMethodModelEx {
    final Properties props;
    final Locale locale;
    Msg(Properties props, Locale locale) { this.props = props; this.locale = locale; }
    @Override public Object exec(List args) throws TemplateModelException {
      String key = ((TemplateScalarModel) args.get(0)).getAsString();
      String pattern = props.getProperty(key);
      if (pattern == null) throw new TemplateModelException("missing message key: " + key);
      Object[] values = new Object[args.size() - 1];
      for (int i = 1; i < args.size(); i++) values[i - 1] = DeepUnwrap.unwrap((freemarker.template.TemplateModel) args.get(i));
      return new MessageFormat(pattern, locale).format(values);
    }
  }

  /** Keycloak's LinkExpirationFormatterMethod: minutes -> "15 minutes" / "2 hours" / "1 day". */
  static class Expiry implements TemplateMethodModelEx {
    final Properties props;
    final Locale locale;
    Expiry(Properties props, Locale locale) { this.props = props; this.locale = locale; }
    @Override public Object exec(List args) throws TemplateModelException {
      long minutes = ((Number) DeepUnwrap.unwrap((freemarker.template.TemplateModel) args.get(0))).longValue();
      long value = minutes;
      String unit = "minutes";
      if (minutes % (60 * 24) == 0) { value = minutes / (60 * 24); unit = "days"; }
      else if (minutes % 60 == 0) { value = minutes / 60; unit = "hours"; }
      String unitText = new MessageFormat(props.getProperty("linkExpirationFormatter.timePeriodUnit." + unit), locale).format(new Object[] {value});
      return value + " " + unitText;
    }
  }

  static Properties load(Path file) throws Exception {
    Properties p = new Properties();
    try (Reader r = new InputStreamReader(Files.newInputStream(file), StandardCharsets.UTF_8)) { p.load(r); }
    return p;
  }

  static String json(String s) {
    StringBuilder b = new StringBuilder("\"");
    for (char c : s.toCharArray()) {
      switch (c) {
        case '"': b.append("\\\""); break;
        case '\\': b.append("\\\\"); break;
        case '\n': b.append("\\n"); break;
        case '\r': b.append("\\r"); break;
        case '\t': b.append("\\t"); break;
        default: if (c < 0x20) b.append(String.format("\\u%04x", (int) c)); else b.append(c);
      }
    }
    return b.append('"').toString();
  }

  record Mail(String name, String subjectKey, String[] subjectArgs, Map<String, Object> extra) {}

  public static void main(String[] argv) throws Exception {
    Path themeEmail = Path.of(argv[0]);
    Path out = Path.of(argv[1]);
    boolean hostile = argv.length > 2 && argv[2].equals("--hostile");
    Files.createDirectories(out);

    Configuration cfg = new Configuration(Configuration.VERSION_2_3_32);
    cfg.setTemplateLoader(new FileTemplateLoader(themeEmail.toFile()));
    cfg.setDefaultEncoding("UTF-8");
    cfg.setObjectWrapper(new BeansWrapperBuilder(Configuration.VERSION_2_3_32).build());
    cfg.setTemplateExceptionHandler(TemplateExceptionHandler.RETHROW_HANDLER);
    cfg.setLogTemplateExceptions(false);

    String realmName = hostile ? "Japan " + PAYLOAD : "Japan Trip";
    String link = hostile
        ? "https://auth.example.com/realms/japan-trip/login-actions/action-token?key=a&b=\"><script>alert(3)</script>"
        : "https://auth.example.com/realms/japan-trip/login-actions/action-token?key=eyJhbGciOiJIUzI1NiIsInR5cCIgOiAiSldUIn0.eyJleHAiOjE3NjAwMDAwMDB9&client_id=japan-trip-frontend&tab_id=Kq2xA";
    String ip = hostile ? PAYLOAD : "203.0.113.42";
    String idp = hostile ? PAYLOAD : "Google";
    String org = hostile ? PAYLOAD : "Familia Dubovis";
    String first = hostile ? PAYLOAD : "Manuel";
    String last = hostile ? PAYLOAD : "Dubovis";
    String newEmail = hostile ? PAYLOAD + "@example.com" : "manuel.nuevo@example.com";
    // Keycloak's credential_type detail: "webauthn-passwordless" is a passkey; the event templates word each type differently.
    String credType = hostile ? PAYLOAD : "webauthn-passwordless";
    String custom = hostile ? PAYLOAD : "Tu cuenta vence pronto. / Your account expires soon.";
    Date when = new Date(1_792_000_000_000L); // fixed so output is reproducible

    List<Mail> mails = new ArrayList<>();
    mails.add(new Mail("email-verification", "emailVerificationSubject", new String[] {}, Map.of()));
    mails.add(new Mail("email-verification-with-code", "emailVerificationCodeSubject", new String[] {}, Map.of("code", "482916")));
    mails.add(new Mail("executeActions", "executeActionsSubject", new String[] {}, Map.of("requiredActions", List.of("UPDATE_PASSWORD", "webauthn-register-passwordless"))));
    mails.add(new Mail("password-reset", "passwordResetSubject", new String[] {}, Map.of()));
    mails.add(new Mail("email-update-confirmation", "emailUpdateConfirmationSubject", new String[] {}, Map.of("newEmail", newEmail)));
    mails.add(new Mail("email-test", "emailTestSubject", new String[] {}, Map.of()));
    mails.add(new Mail("identity-provider-link", "identityProviderLinkSubject", new String[] {idp}, Map.of(
        "identityProviderDisplayName", idp, "identityProviderContext", Map.of("username", hostile ? PAYLOAD : "manuel@gmail.com"))));
    mails.add(new Mail("org-invite", "orgInviteSubject", new String[] {org}, Map.of(
        "organization", Map.of("name", org), "firstName", first, "lastName", last)));
    String[][] events = {
        {"event-login_error", "eventLoginErrorSubject"}, {"event-remove_totp", "eventRemoveTotpSubject"},
        {"event-update_totp", "eventUpdateTotpSubject"}, {"event-update_password", "eventUpdatePasswordSubject"},
        {"event-update_credential", "eventUpdateCredentialSubject"}, {"event-remove_credential", "eventRemoveCredentialSubject"},
        {"event-user_disabled_by_temporary_lockout", "eventUserDisabledByTemporaryLockoutSubject"},
        {"event-user_disabled_by_permanent_lockout", "eventUserDisabledByPermanentLockoutSubject"}};
    for (String[] e : events) {
      mails.add(new Mail(e[0], e[1], new String[] {}, Map.of("event", new EventBean(when, ip, Map.of("credential_type", credType)))));
    }
    // The credential templates (the only ones the realm's e-mail listener sends) branch on credential_type.
    for (String[] v : new String[][] {
        {"event-update_credential-password", "eventUpdateCredentialSubject", "password"},
        {"event-update_credential-other", "eventUpdateCredentialSubject", "recovery-authn-codes"},
        {"event-remove_credential-other", "eventRemoveCredentialSubject", "recovery-authn-codes"}}) {
      mails.add(new Mail(v[0], v[1], new String[] {}, Map.of("event", new EventBean(when, ip, Map.of("credential_type", v[2])))));
    }
    Map<String, Object> wf = new HashMap<>();
    wf.put("subjectKey", "accountDisableNotificationSubject");
    wf.put("messageKey", "accountDisableNotificationBody");
    wf.put("daysRemaining", 7);
    wf.put("reason", hostile ? PAYLOAD : "inactivity");
    wf.put("user", Map.of("firstName", first, "username", "manuel"));
    mails.add(new Mail("workflow-notification", "accountDisableNotificationSubject", new String[] {}, wf));
    Map<String, Object> wfc = new HashMap<>(wf);
    wfc.put("messageKey", "customMessage");
    wfc.put("customMessage", custom);
    mails.add(new Mail("workflow-notification-custom", "accountDisableNotificationSubject", new String[] {}, wfc));

    StringBuilder index = new StringBuilder("[\n");
    boolean firstEntry = true;
    for (String lang : new String[] {"es", "en"}) {
      Locale locale = Locale.forLanguageTag(lang);
      Properties props = load(themeEmail.resolve("messages/messages_" + lang + ".properties"));
      for (Mail m : mails) {
        Map<String, Object> model = new HashMap<>();
        model.put("realmName", realmName);
        model.put("locale", locale);
        model.put("ltr", true);
        model.put("msg", new Msg(props, locale));
        model.put("linkExpirationFormatter", new Expiry(props, locale));
        model.put("properties", Map.of());
        model.put("link", link);
        model.put("linkExpiration", 15);
        model.putAll(m.extra());
        String templateName = m.name().replaceFirst("^(workflow-notification|event-update_credential|event-remove_credential)-.+$", "$1");
        for (String kind : new String[] {"html", "text"}) {
          StringWriter w = new StringWriter();
          cfg.getTemplate(kind + "/" + templateName + ".ftl").process(model, w);
          Files.writeString(out.resolve(m.name() + "." + lang + (kind.equals("html") ? ".html" : ".txt")), w.toString(), StandardCharsets.UTF_8);
        }
        String subject = new MessageFormat(props.getProperty(m.subjectKey()), locale).format(m.subjectArgs());
        if (!firstEntry) index.append(",\n");
        firstEntry = false;
        index.append("  {\"name\":").append(json(m.name())).append(",\"lang\":").append(json(lang)).append(",\"subject\":").append(json(subject)).append("}");
      }
    }
    index.append("\n]\n");
    Files.writeString(out.resolve("index.json"), index.toString(), StandardCharsets.UTF_8);
    System.out.println("rendered " + mails.size() * 2 + " mails (html + text) into " + out + (hostile ? " [hostile]" : ""));
  }
}
