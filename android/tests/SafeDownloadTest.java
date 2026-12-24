package app.nova.browser;
import java.net.URI;
import java.io.IOException;
public class SafeDownloadTest {
  private static void denied(URI base, String u) throws Exception {
    try { SafeDownload.redirect(base, base, u); throw new AssertionError("unsafe redirect accepted"); }
    catch (IOException expected) {}
  }
  public static void main(String[] args) throws Exception {
    URI base=SafeDownload.https("https://example.test/a");
    if(!SafeDownload.redirect(base,base,"/b").toString().equals("https://example.test/b")) throw new AssertionError("relative redirect");
    if(!SafeDownload.redirect(base,base,"https://example.test:443/c").getHost().equals("example.test")) throw new AssertionError("default port");
    for(String u:new String[]{"http://example.test/a","//evil.test/x","https://example.test:444/a","https://user@example.test/a","file:///tmp/x","javascript:alert(1)"})denied(base,u);
    System.out.println("8 safe download redirect checks passed");
  }
}
