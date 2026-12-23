package org.mizar.playground;

import org.junit.Test;
import static org.junit.Assert.*;

/** Pure validation tests; intentionally no OS launch or device-success claim. */
public class MizarSystemActionsTest {
    @Test public void externalUrlsAcceptHttpAndCustomSchemesWithoutChangingQuery() throws Exception {
        for (String value : new String[]{"http://example.com", "https://example.com", "sample://app/open?id=42&page=pages%2Fdetail&query=id%3DA%2526B", "example://", "tel:+123", "sms:123", "mailto:a@example.com", "geo:36.7,119.1", "my-business.v2+test://open?id=1", "ftp://example.com/a"}) assertEquals(value, MizarSystemActions.externalURL(value));
    }
    @Test public void externalUrlsRejectInlineContentPrivateFilesAndMalformedValues() {
        for (String value : new String[]{"", "//example.com", "javascript:alert(1)", "data:text/plain,hello", "file:///private/a", "content://private/a", "intent://page", "about:blank", "http://user:pass@example.com", "http://example.com:0", "app://hello world", "app://a%0a", "app://a\uFEFF", "app://a\uD800"}) {
            try { MizarSystemActions.externalURL(value); fail("Expected rejection"); }
            catch (org.json.JSONException expected) { }
        }
    }
    @Test public void validatesHttpsHostsWithoutPermissiveAddressCoercion() {
        for (String host : new String[]{"example.com", "xn--bcher-kva.example", "127.0.0.1", "[::1]", "[2001:db8::1]", "[1:2:3:4:5:6:7:8]"}) assertTrue(host, MizarSystemActions.hostname(host));
        for (String host : new String[]{"", "example..com", "-example.com", "example.com.", "999.1.1.1", "01.2.3.4", "[1:2:3:4:5:6:7:8:]", "[:1:2:3:4:5:6:7:8]", "[:::1]", "[1::2::3]", "[1:2:3:4:5:6:7:8:9]", "é.com", "a.com\n"}) assertFalse(host, MizarSystemActions.hostname(host));
    }
    @Test public void acceptsAsciiDotAtomMailboxes() {
        assertTrue(MizarSystemActions.mailbox("one.two+tag@example.com"));
        assertTrue(MizarSystemActions.mailbox("o'hara@example.co.uk"));
        assertTrue(MizarSystemActions.mailbox("a!#$%&'*+/=?^_`{|}~-b@example.com"));
    }
    @Test public void rejectsMailboxHeaderInjectionAndUnsupportedForms() {
        for (String mailbox : new String[]{"a@example.com\n", "a\r\nBcc:b@example.com", "name <a@example.com>", "a..b@example.com", ".a@example.com", "a.@example.com", "a@localhost", "a@1.2.3.4", "a@bad-.com", "a@@example.com", "a@example.com?bcc=x@y.com", "a@é.com"}) assertFalse(mailbox, MizarSystemActions.mailbox(mailbox));
    }
    @Test public void rejectsExcessiveMailboxAndHostLengths() {
        assertFalse(MizarSystemActions.mailbox(new String(new char[65]).replace('\0', 'a') + "@example.com"));
        assertFalse(MizarSystemActions.hostname(new String(new char[64]).replace('\0', 'a') + ".com"));
    }
}
