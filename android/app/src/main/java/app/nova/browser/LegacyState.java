package app.nova.browser;

import org.json.JSONArray;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Function;

/** Validate legacy preference values without mutating them or restoring private tabs. */
public final class LegacyState {
    private LegacyState() {}
    private static JSONArray array(String raw,int maxChars) {
        if(raw==null||raw.length()>maxChars||!new Syntax(raw).validArray())return null;
        try{return new JSONArray(raw);}catch(Exception e){return null;}
    }
    // Android JSONTokener accepts non-JSON comments, bare keys, single quotes
    // and trailing separators. Check standard JSON grammar first, including EOF
    // and duplicate decoded object keys, so a permissive parser cannot cause
    // the original questionable preference to be automatically rewritten.
    private static final class Syntax {
        final String s; int i;
        Syntax(String value){s=value;}
        void ws(){while(i<s.length()){char c=s.charAt(i);if(c!=' '&&c!='\t'&&c!='\r'&&c!='\n')return;i++;}}
        boolean eat(char c){if(i<s.length()&&s.charAt(i)==c){i++;return true;}return false;}
        boolean validArray(){ws();if(i>=s.length()||s.charAt(i)!='['||!value(0))return false;ws();return i==s.length();}
        boolean value(int depth){
            ws();if(i>=s.length()||depth>64)return false;char c=s.charAt(i);
            if(c=='['){i++;ws();if(eat(']'))return true;do{if(!value(depth+1))return false;ws();if(eat(']'))return true;}while(eat(','));return false;}
            if(c=='{'){i++;ws();if(eat('}'))return true;Set<String> keys=new HashSet<>();do{
                ws();String k=string(true);if(k==null||!keys.add(k))return false;ws();if(!eat(':')||!value(depth+1))return false;ws();if(eat('}'))return true;
            }while(eat(','));return false;}
            if(c=='"')return string(false)!=null;
            if(c=='t')return literal("true");if(c=='f')return literal("false");if(c=='n')return literal("null");
            return number();
        }
        boolean literal(String token){if(!s.startsWith(token,i))return false;i+=token.length();return true;}
        boolean digit(){return i<s.length()&&s.charAt(i)>='0'&&s.charAt(i)<='9';}
        boolean number(){
            eat('-');if(!digit())return false;
            if(!eat('0'))while(digit())i++;
            if(eat('.')){if(!digit())return false;while(digit())i++;}
            if(eat('e')||eat('E')){if(!eat('+'))eat('-');if(!digit())return false;while(digit())i++;}
            return true;
        }
        String string(boolean keep){
            if(!eat('"'))return null;StringBuilder out=keep?new StringBuilder():null;
            while(i<s.length()){
                char c=s.charAt(i++);if(c=='"')return out==null?"":out.toString();if(c<32)return null;
                if(c=='\\'){
                    if(i>=s.length())return null;char e=s.charAt(i++);
                    switch(e){
                        case '"':case '\\':case '/':c=e;break;
                        case 'b':c='\b';break;case 'f':c='\f';break;case 'n':c='\n';break;case 'r':c='\r';break;case 't':c='\t';break;
                        case 'u':int code=0;for(int n=0;n<4;n++){if(i>=s.length())return null;char h=s.charAt(i++);int d=h>='0'&&h<='9'?h-'0':h>='a'&&h<='f'?h-'a'+10:h>='A'&&h<='F'?h-'A'+10:-1;if(d<0)return null;code=code*16+d;}c=(char)code;break;
                        default:return null;
                    }
                }
                if(out!=null){if(out.length()>=4096)return null;out.append(c);}
            }
            return null;
        }
    }
    private static String text(JSONObject o,String key){Object v=o.opt(key);return v instanceof String?(String)v:null;}
    private static String validated(String raw,Function<String,String> safeUrl){try{return safeUrl.apply(raw);}catch(Exception e){return null;}}
    public static boolean profileId(String s){return s!=null&&s.matches("[0-9a-f]{12}");}
    public static final class Result<T> {
        public final List<T> entries=new ArrayList<>();
        public boolean complete=true;
    }
    public static final class EnvRecord {
        public final String id,name;public final int color;public final JSONObject original;
        EnvRecord(String i,String n,int c,JSONObject o){id=i;name=n;color=c;original=o;}
    }
    public static Result<EnvRecord> envs(String raw){
        Result<EnvRecord> r=new Result<>();JSONArray a=array(raw,2*1024*1024);
        if(a==null){r.complete=false;return r;}Set<String> ids=new HashSet<>();
        if(a.length()>1000)r.complete=false;
        for(int i=0;i<Math.min(a.length(),1000);i++){
            JSONObject o=a.optJSONObject(i);if(o==null){r.complete=false;continue;}
            String id=text(o,"id"),name=text(o,"name");Object color=o.opt("color");
            if(!profileId(id)||name==null||!(color instanceof Number)){r.complete=false;continue;}
            long n=((Number)color).longValue();
            if(n<Integer.MIN_VALUE||n>Integer.MAX_VALUE||((Number)color).doubleValue()!=n||!ids.add(id)){r.complete=false;continue;}
            r.entries.add(new EnvRecord(id,name,(int)n,o));
        }
        return r;
    }
    public static final class SessionRecord {
        public final String mode,env,url;public final int source;
        SessionRecord(String m,String e,String u,int i){mode=m;env=e;url=u;source=i;}
    }
    public static Result<SessionRecord> session(String raw,Set<String> known,int active,Function<String,String> safeUrl){
        Result<SessionRecord> r=new Result<>();JSONArray a=array(raw,1024*1024);
        if(a==null){r.complete=false;return r;}
        if(a.length()>24||active<0||active>=Math.max(1,a.length()))r.complete=false;
        for(int i=0;i<Math.min(a.length(),24);i++){
            JSONObject o=a.optJSONObject(i);if(o==null){r.complete=false;continue;}
            String mode=text(o,"m"),env=text(o,"e"),url=text(o,"u");
            if((!"NORMAL".equals(mode)&&!"ULTRA".equals(mode))||url==null||("ULTRA".equals(mode)&&(!profileId(env)||!known.contains(env)))){r.complete=false;continue;}
            String safe=url.isEmpty()?null:validated(url,safeUrl);
            if(!url.isEmpty()&&safe==null){r.complete=false;continue;}
            r.entries.add(new SessionRecord(mode,"ULTRA".equals(mode)?env:null,safe,i));
        }
        return r;
    }
    public static Result<JSONObject> history(String raw,Function<String,String> safeUrl){
        Result<JSONObject> r=new Result<>();JSONArray a=array(raw,8*1024*1024);
        if(a==null){r.complete=false;return r;}
        if(a.length()>2000)r.complete=false;
        for(int i=0;i<Math.min(a.length(),2000);i++){
            JSONObject o=a.optJSONObject(i);String url=o==null?null:text(o,"u");
            if(o==null||text(o,"t")==null||url==null||validated(url,safeUrl)==null){r.complete=false;continue;}
            r.entries.add(o);
        }
        return r;
    }
    /** Only after explicit native authentication. Malformed ciphertext/preferences stay untouched. */
    public static JSONArray credentials(String raw){
        JSONArray a=array(raw,16*1024*1024);if(a==null||a.length()>10000)return null;
        Set<String> ids=new HashSet<>();
        for(int i=0;i<a.length();i++){
            JSONObject o=a.optJSONObject(i);if(o==null)return null;
            String id=text(o,"id");
            if(id==null||id.isEmpty()||!ids.add(id)||text(o,"o")==null||text(o,"u")==null||text(o,"p")==null)return null;
        }
        return a;
    }
}
