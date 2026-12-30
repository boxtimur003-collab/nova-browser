package app.nova.browser;
import java.util.Set;
import org.json.JSONArray;
public final class LegacyStateTest {
  static final String E="123456abcdef";
  static String url(String s){return s.startsWith("https://")||s.startsWith("http://")?s:null;}
  static void check(boolean b,String label){if(!b)throw new AssertionError(label);}
  public static void main(String[] args)throws Exception{
    var a=LegacyState.envs("[{\"id\":\""+E+"\",\"name\":\"Old profile\",\"color\":-100,\"extra\":true}]");
    check(a.complete&&a.entries.size()==1&&a.entries.get(0).original.getBoolean("extra"),"legacy env valid + unknown field");
    var b=LegacyState.envs("[null,{\"id\":\"../wrong\",\"name\":\"x\",\"color\":1},{\"id\":\""+E+"\",\"name\":\"x\",\"color\":1},{\"id\":\""+E+"\",\"name\":\"duplicate\",\"color\":1}]");
    check(!b.complete&&b.entries.size()==1,"malformed or duplicate env never authorizes overwrite");
    var s=LegacyState.session("[null,{\"m\":\"INCOGNITO\",\"e\":\"\",\"u\":\"https://private.test\"},{\"m\":\"ULTRA\",\"e\":\"missing\",\"u\":\"\"},{\"m\":\"NORMAL\",\"u\":\"file:///secret\"},{\"m\":\"NORMAL\",\"u\":\"https://synthetic.test\"}]",Set.of(E),4,LegacyStateTest::url);
    check(!s.complete&&s.entries.size()==1&&s.entries.get(0).source==4,"partial restores only safe normal and retains original index");
    check(!LegacyState.session("[]",Set.of(E),-1,LegacyStateTest::url).complete,"negative index is invalid");
    var valid=LegacyState.session("[{\"m\":\"ULTRA\",\"e\":\""+E+"\",\"u\":\"\"}]",Set.of(E),0,LegacyStateTest::url);
    check(valid.complete&&valid.entries.get(0).env.equals(E)&&valid.entries.get(0).url==null,"valid ultra uses same existing profile");
    JSONArray many=new JSONArray();for(int i=0;i<25;i++)many.put(new org.json.JSONObject().put("m","NORMAL").put("u",""));
    var cap=LegacyState.session(many.toString(),Set.of(E),24,LegacyStateTest::url);
    check(!cap.complete&&cap.entries.size()==24,"24 cap protects original");
    check(!LegacyState.session("[] []",Set.of(E),0,LegacyStateTest::url).complete,"trailing garbage");
    String good="{\"id\":\""+E+"\",\"name\":\"x\",\"color\":1}";
    for(String invalid:new String[]{"[{id:'"+E+"',name:'x',color:1}]","[/*comment*/"+good+"]","["+good+",]","["+good.substring(0,good.length()-1)+",}]","["+good.replace(":1}",":01}")+"]","["+good.replace(":1}",":1.}")+"]","["+good.replace(":1}",":1e}")+"]","["+good.replace("\"x\"","\"bad\\x\"")+"]","["+good.substring(0,good.length()-1)+",\"\\u0069d\":\""+E+"\"}]"})
      check(!LegacyState.envs(invalid).complete,"strict grammar rejects otherwise valid profile shape: "+invalid);
    check(LegacyState.envs("[{\"id\":\""+E+"\",\"name\":\"escaped \\u0041\",\"color\":-1e0,\"extra\":[true,false,null]}]").complete,"valid JSON escapes/numbers/literals accepted");
    check(!LegacyState.envs("["+"[".repeat(65)+"]".repeat(65)+"]").complete,"deep nesting bounded");
    check(!LegacyState.history("[null,{\"u\":\"https://valid.test\",\"t\":\"Title\"}]",LegacyStateTest::url).complete,"damaged history remains protected");
    check(LegacyState.history("[{\"u\":\"https://valid.test\",\"t\":\"Title\"}]",LegacyStateTest::url).complete,"ordinary history valid");
    check(LegacyState.credentials("[null]")==null,"corrupt legacy vault preserved");
    check(LegacyState.credentials("[{\"id\":\"fixture\",\"o\":\"https://synthetic.test\",\"u\":\"u\",\"p\":\"synthetic\"}]").length()==1,"ordinary synthetic legacy vault");
    System.out.println("PASS 22 Android legacy-state parser checks; synthetic values only");
  }
}
