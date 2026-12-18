package app.nova.browser

import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.SharedPreferences
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.os.SystemClock
import android.text.InputType
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.PopupMenu
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.UUID

private val BG = Color.parseColor("#0B0820")
private val SURF = Color.parseColor("#181338")
private val ACC = Color.parseColor("#7C5CFF")
private val TXT = Color.parseColor("#ECE8FF")
private val DIM = Color.parseColor("#9B92C9")
private val INCOG = Color.parseColor("#A855F7")
private val ENV_COLORS = listOf("#7C5CFF", "#22D3EE", "#F59E0B", "#10B981", "#EF4444", "#EC4899", "#3B82F6", "#84CC16")
    .map { Color.parseColor(it) }

private val TRACKERS = setOf(
    "doubleclick.net", "google-analytics.com", "googletagmanager.com", "googlesyndication.com",
    "googleadservices.com", "facebook.net", "scorecardresearch.com", "hotjar.com", "adnxs.com",
    "criteo.com", "taboola.com", "outbrain.com", "mc.yandex.ru", "amplitude.com", "segment.io",
    "mixpanel.com", "quantserve.com", "adsrvr.org", "rubiconproject.com", "pubmatic.com", "openx.net"
)

private val ENGINES = linkedMapOf(
    "google" to Pair("Google", "https://www.google.com/search?q="),
    "ddg" to Pair("DuckDuckGo", "https://duckduckgo.com/?q="),
    "yandex" to Pair("Яндекс", "https://yandex.ru/search/?text="),
    "bing" to Pair("Bing", "https://www.bing.com/search?q=")
)

private const val ASSET_HOST = "https://appassets.androidplatform.net/"

/** Скрипт, который ловит формы входа и просит у приложения сохранённый пароль. */
private const val PW_JS = """
(function(){
 if(window.__novaPw)return;window.__novaPw=true;
 var B=window.novaBridge;if(!B)return;
 var secure=location.protocol==='https:'||location.hostname==='localhost';
 function vis(e){var r=e.getBoundingClientRect();return r.width>0&&r.height>0;}
 function pws(){return Array.prototype.filter.call(document.querySelectorAll('input[type=password]'),vis);}
 function userFor(pw){var s=pw.form||document,c=s.querySelectorAll('input'),u=null;
  for(var i=0;i<c.length;i++){if(c[i]===pw)break;var t=(c[i].type||'text').toLowerCase();
   if(vis(c[i])&&(t==='text'||t==='email'||t==='tel'))u=c[i];}return u;}
 var last='';
 function snap(){if(!secure)return;var p=pws();
  for(var i=0;i<p.length;i++){if(!p[i].value)continue;var u=userFor(p[i]);
   var k=(u?u.value:'')+'\u0000'+p[i].value;
   if(k!==last){last=k;B.postMessage(JSON.stringify({t:'submit',u:u?u.value:'',p:p[i].value}));}return;}}
 document.addEventListener('submit',snap,true);
 document.addEventListener('keydown',function(e){if(e.key==='Enter')snap();},true);
 document.addEventListener('click',function(e){
  var b=e.target.closest&&e.target.closest('button,input[type=submit],[role=button]');
  if(b&&(b.matches('[type=submit]')||/log|sign|войти|вход|continue|next|submit|далее|продолж/i.test(b.textContent||b.value||'')))snap();},true);
 function set(el,v){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);
  el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}
 B.onmessage=function(e){try{var m=JSON.parse(e.data);
  if(m.t==='fill'){var p=pws()[0];if(!p)return;var u=userFor(p);if(u&&m.u)set(u,m.u);set(p,m.p);}}catch(x){}};
 var asked=false;
 function ask(){if(asked||!secure)return;if(pws().length){asked=true;B.postMessage(JSON.stringify({t:'need'}));}}
 document.addEventListener('DOMContentLoaded',function(){ask();
  if(document.documentElement)new MutationObserver(ask).observe(document.documentElement,{childList:true,subtree:true});});
 setTimeout(ask,800);
})();
"""

class MainActivity : AppCompatActivity() {

    enum class Mode { NORMAL, INCOGNITO, ULTRA }

    class Env(val id: String, var name: String, val color: Int)

    inner class Tab(val id: Int, val mode: Mode, val env: Env?, val web: WebView) {
        var title = ""
        var url = ""
    }

    private val tabs = mutableListOf<Tab>()
    private var cur: Tab? = null
    private var seq = 0
    private var incogProfile: String? = null
    private val envs = mutableListOf<Env>()
    private val handler = Handler(Looper.getMainLooper())
    private var unlockedUntil = 0L
    private var fileCb: ValueCallback<Array<Uri>>? = null

    private lateinit var prefs: SharedPreferences
    private var vault: SharedPreferences? = null
    private lateinit var loader: WebViewAssetLoader
    private lateinit var host: FrameLayout
    private lateinit var addr: EditText
    private lateinit var progress: ProgressBar
    private lateinit var strip: TextView
    private lateinit var bar: LinearLayout
    private lateinit var barText: TextView
    private lateinit var barYes: TextView
    private lateinit var tabCount: TextView
    private lateinit var btnBack: TextView
    private lateinit var btnFwd: TextView
    private lateinit var overlay: LinearLayout
    private lateinit var tabList: LinearLayout

    private val filePicker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        fileCb?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data))
        fileCb = null
    }

    private val multi: Boolean
        get() = WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)

    /* ============================ жизненный цикл ============================ */

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = getSharedPreferences("nova", MODE_PRIVATE)
        vault = try {
            EncryptedSharedPreferences.create(
                this, "nova_vault",
                MasterKey.Builder(this).setKeyScheme(MasterKey.KeyScheme.AES256_GCM).build(),
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        } catch (e: Exception) { null }
        loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        loadEnvs()
        setContentView(buildUi())

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val t = cur
                when {
                    overlay.visibility == View.VISIBLE -> overlay.visibility = View.GONE
                    t != null && t.web.canGoBack() -> t.web.goBack()
                    t != null && tabs.size > 1 -> closeTab(t)
                    else -> finish()
                }
            }
        })

        cleanupProfiles()
        restoreSession()
        handleIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        updateSecure()
    }

    override fun onPause() {
        super.onPause()
        saveSession()
    }

    override fun onDestroy() {
        tabs.forEach { host.removeView(it.web); it.web.destroy() }
        tabs.clear()
        wipeIncognito()
        super.onDestroy()
    }

    private fun handleIntent(i: Intent?) {
        val u = i?.data ?: return
        if (u.scheme == "http" || u.scheme == "https") openTab(Mode.NORMAL, u.toString())
    }

    /* ============================ интерфейс ============================ */

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    private fun pill(radius: Int = 22, fill: Int = SURF, stroke: Int = 0x557C5CFF) = GradientDrawable().apply {
        cornerRadius = dp(radius).toFloat(); setColor(fill); setStroke(dp(1), stroke)
    }

    private fun tv(text: String, size: Float = 16f, color: Int = TXT, onClick: (() -> Unit)? = null) = TextView(this).apply {
        this.text = text; textSize = size; setTextColor(color); gravity = Gravity.CENTER
        if (onClick != null) {
            setOnClickListener { onClick() }
            val o = TypedValue()
            this@MainActivity.theme.resolveAttribute(android.R.attr.selectableItemBackgroundBorderless, o, true)
            setBackgroundResource(o.resourceId)
        }
    }

    private fun lp(w: Int, h: Int, weight: Float = 0f) = LinearLayout.LayoutParams(w, h, weight)

    private fun buildUi(): View {
        val root = FrameLayout(this).apply { setBackgroundColor(BG) }
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }

        // адресная строка
        val top = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(10), dp(8), dp(10), dp(8))
        }
        addr = EditText(this).apply {
            hint = "Поиск или адрес сайта"; setHintTextColor(DIM); setTextColor(TXT); textSize = 15f
            isSingleLine = true; imeOptions = EditorInfo.IME_ACTION_GO
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            background = pill(); setPadding(dp(18), 0, dp(18), 0)
            setOnEditorActionListener { _, _, _ -> go(text.toString()); true }
            setOnFocusChangeListener { v, f -> if (f) (v as EditText).selectAll() }
        }
        top.addView(addr, lp(0, dp(44), 1f))
        col.addView(top, lp(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        // полоса режима (Инкогнито / Ultra)
        strip = TextView(this).apply {
            textSize = 12f; setTextColor(Color.WHITE); gravity = Gravity.CENTER
            setPadding(0, dp(3), 0, dp(3)); visibility = View.GONE
        }
        col.addView(strip, lp(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        progress = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100; visibility = View.GONE; progressTintList = ColorStateList.valueOf(ACC)
        }
        col.addView(progress, lp(ViewGroup.LayoutParams.MATCH_PARENT, dp(3)))

        // панель сообщений (сохранить пароль и т.п.)
        bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#1D1646")); setPadding(dp(14), dp(6), dp(6), dp(6)); visibility = View.GONE
        }
        barText = tv("", 14f).apply { gravity = Gravity.START or Gravity.CENTER_VERTICAL }
        barYes = tv("", 14f, ACC) { }.apply { setPadding(dp(14), dp(10), dp(14), dp(10)); setTypeface(typeface, android.graphics.Typeface.BOLD) }
        val barNo = tv("✕", 16f, DIM) { hideBar() }.apply { setPadding(dp(12), dp(10), dp(12), dp(10)) }
        bar.addView(barText, lp(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        bar.addView(barYes); bar.addView(barNo)
        col.addView(bar, lp(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        host = FrameLayout(this)
        col.addView(host, lp(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))

        // нижняя панель
        val nav = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setBackgroundColor(Color.parseColor("#120E2E")) }
        btnBack = tv("‹", 30f) { cur?.web?.let { if (it.canGoBack()) it.goBack() } }
        btnFwd = tv("›", 30f) { cur?.web?.let { if (it.canGoForward()) it.goForward() } }
        val btnReload = tv("↻", 22f) { cur?.web?.reload() }
        tabCount = tv("1", 13f).apply { background = pill(7, Color.TRANSPARENT, TXT) }
        val tabsCell = FrameLayout(this).apply {
            setOnClickListener { showTabs() }
            addView(tabCount, FrameLayout.LayoutParams(dp(28), dp(28), Gravity.CENTER))
        }
        val btnMenu = tv("⋮", 24f).apply { setOnClickListener { showMenu(this) } }
        for (v in listOf(btnBack, btnFwd, btnReload, tabsCell, btnMenu)) nav.addView(v, lp(0, dp(52), 1f))
        col.addView(nav, lp(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        root.addView(col, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        // экран вкладок
        overlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL; setBackgroundColor(BG); visibility = View.GONE; isClickable = true
            setPadding(dp(14), dp(14), dp(14), dp(10))
        }
        overlay.addView(tv("Вкладки", 20f).apply { gravity = Gravity.START; setPadding(dp(4), dp(4), 0, dp(10)) })
        tabList = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        overlay.addView(ScrollView(this).apply { addView(tabList) }, lp(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
        val actions = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setPadding(0, dp(10), 0, 0) }
        fun act(label: String, color: Int, f: () -> Unit) = tv(label, 14f, color) { f() }.apply {
            background = pill(14, SURF, color and 0x00FFFFFF or 0x66000000); setPadding(dp(6), dp(12), dp(6), dp(12))
        }
        actions.addView(act("+ Вкладка", TXT) { openTab(Mode.NORMAL) }, lp(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { rightMargin = dp(6) })
        actions.addView(act("Инкогнито", INCOG) { openTab(Mode.INCOGNITO) }, lp(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f).apply { rightMargin = dp(6) })
        actions.addView(act("Ultra", Color.parseColor("#38BDF8")) { openTab(Mode.ULTRA) }, lp(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        overlay.addView(actions)
        root.addView(overlay, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        return root
    }

    private fun toast(s: String) = Toast.makeText(this, s, Toast.LENGTH_SHORT).show()

    private fun colorOf(t: Tab) = when (t.mode) { Mode.NORMAL -> ACC; Mode.INCOGNITO -> INCOG; Mode.ULTRA -> t.env?.color ?: ACC }

    private fun labelOf(t: Tab) = when (t.mode) {
        Mode.NORMAL -> "Обычная"; Mode.INCOGNITO -> "Инкогнито"; Mode.ULTRA -> "Ultra · ${t.env?.name}"
    }

    private fun isStart(u: String) = u.startsWith(ASSET_HOST)

    private fun refreshChrome() {
        val t = cur
        tabCount.text = tabs.size.toString()
        if (t == null) return
        if (!addr.hasFocus()) addr.setText(if (isStart(t.url)) "" else t.url)
        btnBack.alpha = if (t.web.canGoBack()) 1f else 0.35f
        btnFwd.alpha = if (t.web.canGoForward()) 1f else 0.35f
        if (t.mode == Mode.NORMAL) strip.visibility = View.GONE else {
            strip.visibility = View.VISIBLE
            strip.text = if (t.mode == Mode.INCOGNITO) "Инкогнито: без следов после сеанса" else "Ultra · ${t.env?.name}: отдельная изолированная среда"
            strip.setBackgroundColor(colorOf(t) and 0x00FFFFFF or 0xCC000000.toInt())
        }
    }

    private fun updateSecure() {
        val t = cur
        if (t != null && t.mode != Mode.NORMAL) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }

    private fun showBar(text: String, yes: String, onYes: () -> Unit) {
        barText.text = text; barYes.text = yes
        barYes.setOnClickListener { hideBar(); onYes() }
        bar.visibility = View.VISIBLE
    }

    private fun hideBar() { bar.visibility = View.GONE }

    private fun hideKeyboard() {
        (getSystemService(INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(addr.windowToken, 0)
        addr.clearFocus()
    }

    private fun showTabs() {
        tabList.removeAllViews()
        for (t in tabs) {
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL
                background = pill(14, SURF, colorOf(t) and 0x00FFFFFF or 0x99000000.toInt())
                setPadding(dp(16), dp(10), dp(4), dp(10))
                setOnClickListener { select(t) }
            }
            val txt = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
            val title = t.title.ifEmpty { if (isStart(t.url)) "Новая вкладка" else t.url.ifEmpty { "Загрузка…" } }
            txt.addView(tv(title, 15f).apply { gravity = Gravity.START; maxLines = 1; ellipsize = TextUtils.TruncateAt.END })
            txt.addView(tv(labelOf(t), 12f, colorOf(t)).apply { gravity = Gravity.START })
            card.addView(txt, lp(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            card.addView(tv("✕", 18f, DIM) { closeTab(t); if (tabs.isNotEmpty()) showTabs() }, lp(dp(48), dp(48)))
            tabList.addView(card, lp(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(8) })
        }
        overlay.visibility = View.VISIBLE
    }

    /* ============================ вкладки ============================ */

    private fun engineUrl() = (ENGINES[prefs.getString("engine", "google")] ?: ENGINES.getValue("google")).second

    private fun startUrl(mode: Mode) =
        "${ASSET_HOST}assets/start.html?mode=${mode.name.lowercase()}&se=${prefs.getString("engine", "google")}"

    private fun toUrl(input: String): String? {
        val s = input.trim()
        if (s.isEmpty()) return null
        if (Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(s)) return s
        if (!s.contains(' ') && Regex("^[\\w-]+(\\.[\\w-]+)+(:\\d+)?([/?#].*)?$").matches(s)) return "https://$s"
        return engineUrl() + Uri.encode(s)
    }

    private fun go(input: String) {
        hideKeyboard()
        val u = toUrl(input) ?: return
        val t = cur ?: openTab(Mode.NORMAL, u) ?: return
        if (t.url != u) t.web.loadUrl(u)
    }

    private fun tabOf(v: WebView?) = tabs.firstOrNull { it.web === v }

    private fun needNewWebView() {
        AlertDialog.Builder(this)
            .setTitle("Нужно обновить WebView")
            .setMessage("Режимы Инкогнито и Ultra используют раздельные профили, для них требуется Android System WebView версии 110 или новее. Обновите его в Google Play и перезапустите Nova.")
            .setPositiveButton("OK", null).show()
    }

    private fun openTab(mode: Mode, url: String? = null, env: Env? = null, activate: Boolean = true, load: Boolean = true): Tab? {
        var profile: String? = null
        var e = env
        if (mode != Mode.NORMAL) {
            if (!multi) { needNewWebView(); return null }
            if (mode == Mode.INCOGNITO) {
                if (incogProfile == null) incogProfile = "incog_" + UUID.randomUUID().toString().replace("-", "").take(12)
                profile = incogProfile
            } else {
                if (e == null) e = newEnv()
                profile = "ultra_" + e.id
            }
        }
        val w = createWebView(mode, profile)
        val t = Tab(++seq, mode, e, w)
        tabs.add(t)
        w.visibility = View.GONE
        host.addView(w, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        if (load) w.loadUrl(url ?: startUrl(mode))
        if (activate) select(t) else refreshChrome()
        return t
    }

    private fun select(t: Tab) {
        cur = t
        for (x in tabs) x.web.visibility = if (x === t) View.VISIBLE else View.GONE
        overlay.visibility = View.GONE
        hideBar(); hideKeyboard()
        updateSecure(); refreshChrome()
        progress.visibility = View.GONE
    }

    private fun closeTab(t: Tab) {
        val i = tabs.indexOf(t)
        if (i < 0) return
        tabs.removeAt(i)
        host.removeView(t.web); t.web.destroy()
        if (t.mode == Mode.INCOGNITO && tabs.none { it.mode == Mode.INCOGNITO }) wipeIncognito()
        if (tabs.isEmpty()) openTab(Mode.NORMAL)
        else if (cur === t) select(tabs[minOf(i, tabs.size - 1)])
        else refreshChrome()
    }

    /* ============================ WebView и изоляция ============================ */

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(mode: Mode, profile: String?): WebView {
        val w = WebView(this)
        if (profile != null) {
            // Каждый профиль хранит свои cookie, localStorage, кэш и разрешения отдельно
            ProfileStore.getInstance().getOrCreateProfile(profile)
            WebViewCompat.setProfile(w, profile)
        }
        w.setBackgroundColor(BG)
        w.settings.apply {
            javaScriptEnabled = true; domStorageEnabled = true
            allowFileAccess = false; allowContentAccess = false
            builtInZoomControls = true; displayZoomControls = false
            setSupportMultipleWindows(true); javaScriptCanOpenWindowsAutomatically = false
            mediaPlaybackRequiresUserGesture = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            safeBrowsingEnabled = true
            useWideViewPort = true; loadWithOverviewMode = true
        }
        val cm = profile?.let { ProfileStore.getInstance().getProfile(it)?.cookieManager } ?: CookieManager.getInstance()
        cm.setAcceptCookie(true)
        cm.setAcceptThirdPartyCookies(w, mode == Mode.NORMAL)
        if (mode != Mode.NORMAL) w.importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS

        w.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                val s = r.url.scheme
                return !(s == "http" || s == "https")
            }

            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
                loader.shouldInterceptRequest(r.url)?.let { return it }
                if (mode != Mode.NORMAL && blocked(r.url.host)) {
                    return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
                }
                return null
            }

            override fun onPageStarted(v: WebView, u: String?, f: Bitmap?) {
                val t = tabOf(v) ?: return
                t.url = u ?: ""
                if (t === cur) refreshChrome()
            }

            override fun onPageFinished(v: WebView, u: String?) {
                val t = tabOf(v) ?: return
                t.url = u ?: ""
                if (t.mode == Mode.NORMAL && !isStart(t.url) && t.url.startsWith("http")) addHistory(t)
                if (t === cur) refreshChrome()
            }
        }

        w.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(v: WebView?, p: Int) {
                if (v === cur?.web) {
                    progress.progress = p
                    progress.visibility = if (p < 100) View.VISIBLE else View.GONE
                }
            }

            override fun onReceivedTitle(v: WebView?, title: String?) { tabOf(v)?.title = title ?: "" }

            override fun onCreateWindow(v: WebView?, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message?): Boolean {
                val src = tabOf(v) ?: return false
                val msg = resultMsg ?: return false
                val transport = msg.obj as? WebView.WebViewTransport ?: return false
                if (src.mode == Mode.ULTRA && prefs.getBoolean("ultraNewEnv", true)) {
                    // Ссылка из Ultra открывается в НОВОЙ изолированной среде: ловим адрес и открываем отдельную вкладку
                    val tmp = WebView(this@MainActivity)
                    var done = false
                    val grab = { u: String ->
                        if (!done && (u.startsWith("http://") || u.startsWith("https://"))) {
                            done = true
                            handler.post { openTab(Mode.ULTRA, u); tmp.destroy() }
                        }
                    }
                    tmp.webViewClient = object : WebViewClient() {
                        override fun shouldOverrideUrlLoading(w: WebView, r: WebResourceRequest): Boolean { grab(r.url.toString()); return true }
                        override fun onPageStarted(w: WebView, u: String?, f: Bitmap?) { u?.let { grab(it) } }
                    }
                    transport.webView = tmp
                    msg.sendToTarget()
                    return true
                }
                val nt = openTab(src.mode, null, src.env, activate = true, load = false) ?: return false
                transport.webView = nt.web
                msg.sendToTarget()
                return true
            }

            override fun onShowFileChooser(v: WebView?, cb: ValueCallback<Array<Uri>>?, p: FileChooserParams?): Boolean {
                val intent = p?.createIntent() ?: return false
                fileCb?.onReceiveValue(null)
                fileCb = cb
                return try { filePicker.launch(intent); true } catch (e: Exception) { fileCb = null; false }
            }
            // onPermissionRequest не переопределён: камера, микрофон и геолокация сайтам запрещены
        }

        w.setDownloadListener { url, ua, cd, mime, _ ->
            if (mode == Mode.NORMAL) {
                val r = DownloadManager.Request(Uri.parse(url))
                r.setMimeType(mime)
                r.addRequestHeader("User-Agent", ua)
                CookieManager.getInstance().getCookie(url)?.let { r.addRequestHeader("Cookie", it) }
                r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                r.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, URLUtil.guessFileName(url, cd, mime))
                (getSystemService(DOWNLOAD_SERVICE) as DownloadManager).enqueue(r)
                toast("Загрузка началась")
            } else toast("В режимах Инкогнито и Ultra загрузки отключены ради изоляции")
        }

        w.setOnLongClickListener { v ->
            val res = (v as WebView).hitTestResult
            val u = res.extra
            if (u != null && (res.type == WebView.HitTestResult.SRC_ANCHOR_TYPE || res.type == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE)) {
                AlertDialog.Builder(this).setItems(arrayOf("Открыть в новой вкладке", "Копировать ссылку")) { _, i ->
                    if (i == 0) {
                        val src = tabOf(v)
                        if (src?.mode == Mode.ULTRA && prefs.getBoolean("ultraNewEnv", true)) openTab(Mode.ULTRA, u)
                        else openTab(src?.mode ?: Mode.NORMAL, u, src?.env)
                    } else (getSystemService(CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("url", u))
                }.show()
                true
            } else false
        }

        // мост для менеджера паролей
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) &&
            WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) && vault != null
        ) {
            WebViewCompat.addWebMessageListener(w, "novaBridge", setOf("*")) { view, message, origin, isMain, reply ->
                if (isMain) onBridge(view, message.data, origin, reply)
            }
            WebViewCompat.addDocumentStartJavaScript(w, PW_JS, setOf("*"))
        }
        return w
    }

    private fun blocked(h: String?) = h != null && TRACKERS.any { h == it || h.endsWith(".$it") }

    private fun wipeProfile(name: String) {
        try {
            val ps = ProfileStore.getInstance()
            ps.getProfile(name)?.let { it.cookieManager.removeAllCookies(null); it.webStorage.deleteAllData() }
            ps.deleteProfile(name)
        } catch (e: Exception) { /* профиль ещё используется: данные уже очищены */ }
    }

    private fun wipeIncognito() {
        incogProfile?.let { if (multi) wipeProfile(it) }
        incogProfile = null
    }

    private fun cleanupProfiles() {
        if (!multi) return
        try { ProfileStore.getInstance().allProfileNames.filter { it.startsWith("incog_") }.forEach { wipeProfile(it) } } catch (e: Exception) { /* ignore */ }
    }

    /* ============================ среды Ultra ============================ */

    private fun loadEnvs() {
        envs.clear()
        val a = JSONArray(prefs.getString("envs", "[]"))
        for (i in 0 until a.length()) a.getJSONObject(i).let { envs.add(Env(it.getString("id"), it.getString("name"), it.getInt("color"))) }
    }

    private fun saveEnvs() {
        val a = JSONArray()
        envs.forEach { a.put(JSONObject().put("id", it.id).put("name", it.name).put("color", it.color)) }
        prefs.edit().putString("envs", a.toString()).apply()
    }

    private fun newEnv(): Env {
        val n = (envs.mapNotNull { Regex("(\\d+)$").find(it.name)?.value?.toIntOrNull() }.maxOrNull() ?: 0) + 1
        val seqNo = prefs.getInt("envSeq", 0)
        prefs.edit().putInt("envSeq", seqNo + 1).apply()
        val e = Env(UUID.randomUUID().toString().replace("-", "").take(12), "Среда $n", ENV_COLORS[seqNo % ENV_COLORS.size])
        envs.add(e); saveEnvs()
        return e
    }

    private fun envsDialog() {
        val b = AlertDialog.Builder(this).setTitle("Среды Ultra")
            .setPositiveButton("Новая среда") { _, _ -> openTab(Mode.ULTRA) }
            .setNegativeButton("Закрыть", null)
        if (envs.isEmpty()) b.setMessage("Пока нет сред. Каждая среда хранит свои входы и данные отдельно. Закрытие вкладки не удаляет среду.")
        else {
            val labels = envs.map { e -> val n = tabs.count { it.env?.id == e.id }; "● ${e.name}" + if (n > 0) "  (открыта: $n)" else "" }.toTypedArray()
            b.setItems(labels) { _, i -> envActions(envs[i]) }
        }
        b.show()
    }

    private fun envActions(e: Env) {
        AlertDialog.Builder(this).setTitle(e.name).setItems(arrayOf("Открыть", "Переименовать", "Удалить полностью")) { _, i ->
            when (i) {
                0 -> tabs.firstOrNull { it.env?.id == e.id }?.let { select(it) } ?: openTab(Mode.ULTRA, null, e)
                1 -> askText("Название среды", e.name) { if (it.isNotBlank()) { e.name = it.trim().take(40); saveEnvs(); refreshChrome() } }
                2 -> AlertDialog.Builder(this).setTitle("Удалить «${e.name}»?")
                    .setMessage("Будут стёрты cookie, входы, кэш и все данные этой среды. Это нельзя отменить.")
                    .setPositiveButton("Удалить") { _, _ ->
                        tabs.filter { it.env?.id == e.id }.forEach { closeTab(it) }
                        wipeProfile("ultra_" + e.id)
                        envs.remove(e); saveEnvs(); toast("Среда удалена")
                    }.setNegativeButton("Отмена", null).show()
            }
        }.show()
    }

    private fun askText(title: String, initial: String, ok: (String) -> Unit) {
        val e = EditText(this).apply { setText(initial); isSingleLine = true; setPadding(dp(24), dp(16), dp(24), dp(16)) }
        AlertDialog.Builder(this).setTitle(title).setView(e)
            .setPositiveButton("OK") { _, _ -> ok(e.text.toString()) }.setNegativeButton("Отмена", null).show()
    }

    /* ============================ сессия и история ============================ */

    private fun saveSession() {
        val a = JSONArray()
        var active = 0
        var n = 0
        for (t in tabs) {
            if (t.mode == Mode.INCOGNITO) continue
            if (t === cur) active = n
            a.put(JSONObject().put("m", t.mode.name).put("e", t.env?.id ?: "").put("u", if (isStart(t.url)) "" else t.url))
            n++
        }
        prefs.edit().putString("session", a.toString()).putInt("sessionActive", active).apply()
    }

    private fun restoreSession() {
        val opened = mutableListOf<Tab>()
        try {
            val a = JSONArray(prefs.getString("session", "[]"))
            for (i in 0 until a.length()) {
                val o = a.getJSONObject(i)
                val mode = Mode.valueOf(o.getString("m"))
                val u = o.optString("u").ifEmpty { null }
                var env: Env? = null
                if (mode == Mode.ULTRA) {
                    env = envs.firstOrNull { it.id == o.optString("e") }
                    if (env == null) continue
                }
                openTab(mode, u, env, activate = false)?.let { opened.add(it) }
            }
        } catch (e: Exception) { /* повреждённая сессия: начнём с нуля */ }
        if (opened.isEmpty()) openTab(Mode.NORMAL)
        else select(opened[minOf(prefs.getInt("sessionActive", 0), opened.size - 1)])
    }

    private fun addHistory(t: Tab) {
        val a = JSONArray(prefs.getString("history", "[]"))
        if (a.length() > 0 && a.getJSONObject(a.length() - 1).getString("u") == t.url) return
        a.put(JSONObject().put("t", t.title.ifEmpty { t.url }).put("u", t.url))
        val out = JSONArray()
        for (i in maxOf(0, a.length() - 200) until a.length()) out.put(a.get(i))
        prefs.edit().putString("history", out.toString()).apply()
    }

    private fun historyDialog() {
        val a = JSONArray(prefs.getString("history", "[]"))
        val items = (a.length() - 1 downTo 0).map { a.getJSONObject(it) }
        val b = AlertDialog.Builder(this).setTitle("История (обычный режим)")
            .setNegativeButton("Закрыть", null)
            .setNeutralButton("Очистить") { _, _ -> prefs.edit().remove("history").apply(); toast("История очищена") }
        if (items.isEmpty()) b.setMessage("Пока пусто. В режимах Инкогнито и Ultra история не ведётся.")
        else b.setItems(items.map { it.getString("t") }.toTypedArray()) { _, i ->
            val u = items[i].getString("u")
            if (cur?.mode == Mode.NORMAL) cur?.web?.loadUrl(u) else openTab(Mode.NORMAL, u)
        }
        b.show()
    }

    private fun settingsDialog() {
        val eng = ENGINES[prefs.getString("engine", "google")]?.first ?: "Google"
        val envOn = prefs.getBoolean("ultraNewEnv", true)
        AlertDialog.Builder(this).setTitle("Настройки").setItems(arrayOf(
            "Поиск: $eng",
            "Ссылки из Ultra в новой среде: ${if (envOn) "да" else "нет"}",
            "Nova 0.1.0"
        )) { _, i ->
            when (i) {
                0 -> {
                    val keys = ENGINES.keys.toList()
                    AlertDialog.Builder(this).setTitle("Поисковая система")
                        .setSingleChoiceItems(ENGINES.values.map { it.first }.toTypedArray(), keys.indexOf(prefs.getString("engine", "google"))) { d, k ->
                            prefs.edit().putString("engine", keys[k]).apply(); d.dismiss()
                        }.show()
                }
                1 -> {
                    prefs.edit().putBoolean("ultraNewEnv", !envOn).apply()
                    toast(if (!envOn) "Ссылки из Ultra откроются в новой среде" else "Ссылки из Ultra откроются в той же среде (нужно для входа через всплывающие окна)")
                }
            }
        }.setNegativeButton("Закрыть", null).show()
    }

    private fun showMenu(anchor: View) {
        val m = PopupMenu(this, anchor)
        listOf("Новая вкладка", "Инкогнито", "Ultra Incognito", "Среды Ultra", "Менеджер паролей", "История", "Настройки")
            .forEachIndexed { i, s -> m.menu.add(0, i, i, s) }
        m.setOnMenuItemClickListener {
            when (it.itemId) {
                0 -> openTab(Mode.NORMAL)
                1 -> openTab(Mode.INCOGNITO)
                2 -> openTab(Mode.ULTRA)
                3 -> envsDialog()
                4 -> passwordsDialog()
                5 -> historyDialog()
                6 -> settingsDialog()
            }
            true
        }
        m.show()
    }

    /* ============================ менеджер паролей ============================ */

    private fun unlocked() = SystemClock.elapsedRealtime() < unlockedUntil

    private fun auth(reason: String, ok: () -> Unit) {
        if (unlocked()) { ok(); return }
        val types = BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL
        if (BiometricManager.from(this).canAuthenticate(types) != BiometricManager.BIOMETRIC_SUCCESS) {
            toast("Включите блокировку экрана (PIN, отпечаток или лицо), чтобы пользоваться паролями")
            return
        }
        val prompt = BiometricPrompt(this, ContextCompat.getMainExecutor(this), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                unlockedUntil = SystemClock.elapsedRealtime() + 5 * 60 * 1000
                ok()
            }
        })
        prompt.authenticate(
            BiometricPrompt.PromptInfo.Builder().setTitle("Nova").setSubtitle(reason).setAllowedAuthenticators(types).build()
        )
    }

    private fun creds() = JSONArray(vault?.getString("e", "[]") ?: "[]")

    private fun originStr(u: Uri) = "${u.scheme}://${u.host}" + if (u.port != -1) ":${u.port}" else ""

    private fun hostOf(o: String) = Uri.parse(o).host ?: o

    private fun findCred(o: String): JSONObject? {
        val a = creds()
        var best: JSONObject? = null
        for (i in 0 until a.length()) {
            val x = a.getJSONObject(i)
            if (x.getString("o") == o && (best == null || x.getLong("ts") > best.getLong("ts"))) best = x
        }
        return best
    }

    private fun saveCred(o: String, u: String, p: String) {
        val a = creds()
        val out = JSONArray()
        var found = false
        for (i in 0 until a.length()) {
            val x = a.getJSONObject(i)
            if (x.getString("o") == o && x.getString("u") == u) { x.put("p", p).put("ts", System.currentTimeMillis()); found = true }
            out.put(x)
        }
        if (!found) out.put(JSONObject().put("id", UUID.randomUUID().toString()).put("o", o).put("u", u).put("p", p).put("ts", System.currentTimeMillis()))
        vault?.edit()?.putString("e", out.toString())?.apply()
    }

    private fun removeCred(id: String) {
        val a = creds()
        val out = JSONArray()
        for (i in 0 until a.length()) if (a.getJSONObject(i).getString("id") != id) out.put(a.get(i))
        vault?.edit()?.putString("e", out.toString())?.apply()
    }

    private fun onBridge(v: WebView, data: String?, origin: Uri, reply: JavaScriptReplyProxy) {
        val t = tabOf(v) ?: return
        if (origin.scheme != "https" && origin.host != "localhost") return
        val o = originStr(origin)
        val j = try { JSONObject(data ?: return) } catch (e: Exception) { return }
        when (j.optString("t")) {
            "submit" -> {
                if (t.mode == Mode.INCOGNITO) return
                val u = j.optString("u"); val p = j.optString("p")
                if (p.isEmpty()) return
                val ex = creds().let { a -> (0 until a.length()).map { a.getJSONObject(it) }.firstOrNull { it.getString("o") == o && it.getString("u") == u } }
                if (ex != null && ex.getString("p") == p) return
                val upd = ex != null
                showBar("${if (upd) "Обновить" else "Сохранить"} пароль для ${hostOf(o)}?", if (upd) "Обновить" else "Сохранить") {
                    auth("Сохранить пароль") { saveCred(o, u, p); toast("Пароль сохранён") }
                }
            }
            "need" -> {
                val c = findCred(o) ?: return
                val send = {
                    try { reply.postMessage(JSONObject().put("t", "fill").put("u", c.getString("u")).put("p", c.getString("p")).toString()) }
                    catch (e: Exception) { /* страница уже ушла */ }
                }
                if (unlocked()) send() else showBar("Есть сохранённый пароль для ${hostOf(o)}", "Заполнить") { auth("Заполнить пароль") { send() } }
            }
        }
    }

    private fun passwordsDialog() {
        if (vault == null) { toast("Защищённое хранилище недоступно на этом устройстве"); return }
        window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        auth("Открыть менеджер паролей") {
            val a = creds()
            val items = (0 until a.length()).map { a.getJSONObject(it) }
            val b = AlertDialog.Builder(this).setTitle("Пароли").setNegativeButton("Закрыть", null)
                .setOnDismissListener { updateSecure() }
            if (items.isEmpty()) b.setMessage("Сохранённых паролей нет. В режиме Инкогнито пароли не сохраняются.")
            else b.setItems(items.map { "${hostOf(it.getString("o"))} — ${it.getString("u").ifEmpty { "без имени" }}" }.toTypedArray()) { _, i ->
                val x = items[i]
                AlertDialog.Builder(this).setTitle(hostOf(x.getString("o"))).setItems(arrayOf("Показать пароль", "Удалить")) { _, k ->
                    if (k == 0) AlertDialog.Builder(this).setTitle(x.getString("u")).setMessage(x.getString("p")).setPositiveButton("Закрыть", null).show()
                    else { removeCred(x.getString("id")); toast("Удалено") }
                }.show()
            }
            b.show()
        }
    }
}
