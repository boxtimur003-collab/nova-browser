package app.nova.browser

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.SharedPreferences
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.net.http.SslError
import android.os.Bundle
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
import android.webkit.SslErrorHandler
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
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.UUID
import java.io.File
import java.util.concurrent.Executors

private val BG = Color.parseColor("#151B27")
private val SURF = Color.parseColor("#242E3F")
private val ACC = Color.parseColor("#9CAAFF")
private val TXT = Color.parseColor("#EDF2FC")
private val DIM = Color.parseColor("#A6B2C9")
private val INCOG = Color.parseColor("#A855F7")
private val ENV_COLORS = listOf("#9CAAFF", "#22D3EE", "#F59E0B", "#10B981", "#EF4444", "#EC4899", "#3B82F6", "#84CC16")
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

/** Strict HTTP(S) URL policy for user and page navigation. */
private fun safeWebUrl(raw: String?): String? {
    if (raw == null || raw.length > 8192 || raw.any { it.code < 32 || it.code in 127..159 || it.code in 0x202a..0x202e || it.code in 0x2066..0x2069 }) return null
    val uri = try { Uri.parse(raw) } catch (_: Exception) { return null }
    if (uri.scheme?.lowercase() !in listOf("https", "http") || uri.host.isNullOrBlank() || uri.userInfo != null) return null
    // Reject ambiguous authority and disguised local filesystem path.
    if (raw.contains('\\')) return null
    return raw
}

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
    private var vaultVisible = false
    private var vaultDialog: AlertDialog? = null
    private var activityActive = false
    private val vaultExpiry = Runnable { if(!unlocked()) closeVaultDialog() }
    private var fileCb: ValueCallback<Array<Uri>>? = null
    private var fileTab: Tab? = null
    private var fileUrl: String? = null
    private var filePickerInFlight = false
    private var downloadPrompt = false
    private data class DownloadChoice(val tabId: Int, val page: String, val url: String, val name: String)
    private var pendingDownload: DownloadChoice? = null
    private var downloadRunning = false
    private val downloadExecutor = Executors.newSingleThreadExecutor()
    private val pendingUltraCleanup = mutableSetOf<String>()
    private val envRecords = linkedMapOf<String, JSONObject>()
    private var envsWritable = true
    private var cleanupWritable = true
    private var sessionWritable = true
    private var historyWritable = true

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
        val selected = if (fileTab === cur && fileTab?.web?.url == fileUrl)
            WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data)?.filter { it.scheme == "content" }?.toTypedArray()
            else null
        fileCb?.onReceiveValue(selected)
        fileCb = null; fileTab = null; fileUrl = null; filePickerInFlight = false
    }

    private val downloadPicker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val request = pendingDownload
        pendingDownload = null
        val target = result.data?.data
        if (result.resultCode == android.app.Activity.RESULT_OK && request != null && target?.scheme == "content" && cur?.id == request.tabId &&
            cur?.web?.url == request.page && !downloadRunning && !isDestroyed) {
            downloadRunning = true
            toast("Загрузка началась")
            downloadExecutor.execute {
                var tmp: File? = null
                var success = false
                try {
                    val staging = File.createTempFile("download-", ".part", cacheDir)
                    tmp = staging
                    SafeDownload.fetch(request.url, staging)
                    if (Thread.currentThread().isInterrupted) throw java.io.IOException("Cancelled")
                    contentResolver.openOutputStream(target, "w")?.use { out ->
                        staging.inputStream().use { input -> input.copyTo(out) }
                    } ?: throw java.io.IOException("Cannot open destination")
                    success = true
                } catch (_: Exception) { /* Generic local UI feedback; no URL/token log. */ }
                finally { tmp?.delete() }
                val done = success
                runOnUiThread {
                    downloadRunning = false
                    if (!isDestroyed) toast(if (done) "Файл сохранён: ${request.name}" else "Загрузка не завершена. HTTPS-переходы на другой сайт запрещены; проверьте ссылку.")
                }
            }
        }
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
        val pending = try { prefs.getStringSet("pendingUltraCleanup", emptySet())?.toSet() } catch (_: Exception) { null }
        if (pending == null || !envsWritable || pending.any { id -> !LegacyState.profileId(id) || envs.none { it.id == id } }) cleanupWritable = false
        else pendingUltraCleanup.addAll(pending)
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
        if (!envsWritable || !cleanupWritable) toast("Данные сред не удалось проверить. Автоматические изменения и очистка отключены.")
        handleIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        activityActive = true
        updateSecure()
    }

    override fun onPause() {
        activityActive = false
        unlockedUntil = 0L
        closeVaultDialog()
        super.onPause()
        saveSession()
    }

    override fun onDestroy() {
        closeVaultDialog()
        fileCb?.onReceiveValue(null); fileCb = null; fileTab = null; fileUrl = null
        downloadExecutor.shutdownNow()
        tabs.forEach { host.removeView(it.web); it.web.destroy() }
        tabs.clear()
        wipeIncognito()
        super.onDestroy()
    }

    private fun handleIntent(i: Intent?) {
        val u = i?.data ?: return
        safeWebUrl(u.toString())?.let { openTab(Mode.NORMAL, it) }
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
        addr.contentDescription = "Адрес или поисковый запрос"
        top.addView(addr, lp(0, dp(48), 1f))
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
        val nav = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; setBackgroundColor(Color.parseColor("#1E2736")) }
        btnBack = tv("‹", 30f) { cur?.web?.let { if (it.canGoBack()) it.goBack() } }
        btnFwd = tv("›", 30f) { cur?.web?.let { if (it.canGoForward()) it.goForward() } }
        val btnReload = tv("↻", 22f) { cur?.web?.reload() }
        tabCount = tv("1", 13f).apply { background = pill(7, Color.TRANSPARENT, TXT) }
        val tabsCell = FrameLayout(this).apply {
            setOnClickListener { showTabs() }
            addView(tabCount, FrameLayout.LayoutParams(dp(28), dp(28), Gravity.CENTER))
        }
        val btnMenu = tv("⋮", 24f).apply { setOnClickListener { showMenu(this) } }
        btnBack.contentDescription = "Назад"
        btnFwd.contentDescription = "Вперёд"
        btnReload.contentDescription = "Обновить"
        tabsCell.contentDescription = "Вкладки"
        btnMenu.contentDescription = "Меню браузера"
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
        val insecure = t.url.startsWith("http://", ignoreCase = true)
        addr.contentDescription = if (insecure) "Незашифрованный HTTP. Адрес сайта" else "Адрес или поисковый запрос"
        btnBack.alpha = if (t.web.canGoBack()) 1f else 0.35f
        btnFwd.alpha = if (t.web.canGoForward()) 1f else 0.35f
        if (t.mode == Mode.NORMAL && !insecure) strip.visibility = View.GONE else {
            strip.visibility = View.VISIBLE
            val modeText = when (t.mode) { Mode.NORMAL -> ""; Mode.INCOGNITO -> "Инкогнито · очистка может завершиться после перезапуска"; Mode.ULTRA -> "Ultra · ${t.env?.name}: отдельная изолированная среда" }
            strip.text = listOf(modeText, if (insecure) "HTTP: соединение не зашифровано" else "").filter { it.isNotEmpty() }.joinToString(" · ")
            strip.setBackgroundColor(colorOf(t) and 0x00FFFFFF or 0xCC000000.toInt())
        }
    }

    private fun updateSecure() {
        val t = cur
        if (vaultVisible || (t != null && t.mode != Mode.NORMAL)) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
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

    private fun engineKey(): String = try { prefs.getString("engine","google")?.takeIf{ENGINES.containsKey(it)}?:"google" } catch(_:Exception){"google"}
    private fun ultraNewEnv(): Boolean = try {prefs.getBoolean("ultraNewEnv",true)}catch(_:Exception){true}
    private fun engineUrl() = ENGINES.getValue(engineKey()).second

    private fun startUrl(mode: Mode) =
        "${ASSET_HOST}assets/start.html?mode=${mode.name.lowercase()}&se=${engineKey()}"

    private fun toUrl(input: String): String? {
        val s = input.trim()
        if (s.isEmpty()) return null
        if (Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(s)) return safeWebUrl(s)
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
            .setMessage("Режимы Инкогнито и Ultra используют раздельные профили, для них требуется Android System WebView версии 110 или новее. Обновите его в Google Play и перезапустите TimurBrowser.")
            .setPositiveButton("OK", null).show()
    }

    private fun openTab(mode: Mode, url: String? = null, env: Env? = null, activate: Boolean = true, load: Boolean = true): Tab? {
        if (tabs.size >= 24) { toast("Закройте одну из вкладок (максимум 24)"); return null }
        var profile: String? = null
        var e = env
        if (mode != Mode.NORMAL) {
            if (!multi) { needNewWebView(); return null }
            if (mode == Mode.INCOGNITO) {
                if (incogProfile == null) incogProfile = "incog_" + UUID.randomUUID().toString().replace("-", "").take(12)
                profile = incogProfile
            } else {
                if (e == null) e = newEnv() ?: return null
                if(!cleanupWritable){toast("Не удалось подтвердить состояние среды");return null}
                if (pendingUltraCleanup.contains(e.id)) { toast("Среда ожидает очистки"); return null }
                profile = "ultra_" + e.id
            }
        }
        val w = createWebView(mode, profile) ?: return null
        val t = Tab(++seq, mode, e, w)
        tabs.add(t)
        w.visibility = View.GONE
        host.addView(w, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        if (load) w.loadUrl(safeWebUrl(url) ?: startUrl(mode))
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
        if (fileTab === t) { fileCb?.onReceiveValue(null); fileCb = null; fileTab = null; fileUrl = null }
        tabs.removeAt(i)
        host.removeView(t.web); t.web.destroy()
        if (t.mode == Mode.INCOGNITO && tabs.none { it.mode == Mode.INCOGNITO }) wipeIncognito()
        if (tabs.isEmpty()) openTab(Mode.NORMAL)
        else if (cur === t) select(tabs[minOf(i, tabs.size - 1)])
        else refreshChrome()
    }

    /* ============================ WebView и изоляция ============================ */

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(mode: Mode, profile: String?): WebView? {
        val w = WebView(this)
        val profileCookies: CookieManager = try {
            if (mode == Mode.NORMAL) {
                if (profile != null) throw IllegalStateException("normal profile mismatch")
                CookieManager.getInstance()
            } else {
                if (profile == null || !profile.matches(Regex("^(incog|ultra)_[0-9a-f]{12}$"))) throw IllegalStateException("private profile missing")
                val expected = ProfileStore.getInstance().getOrCreateProfile(profile)
                WebViewCompat.setProfile(w, profile)
                val actual = WebViewCompat.getProfile(w)
                if (actual.name != profile || expected.name != profile) throw IllegalStateException("private profile mismatch")
                actual.cookieManager
            }
        } catch (_: Exception) {
            w.destroy()
            toast("Изолированный профиль недоступен. Вкладка не открыта.")
            return null
        }
        w.setBackgroundColor(BG)
        w.settings.apply {
            javaScriptEnabled = true; domStorageEnabled = true
            allowFileAccess = false; allowContentAccess = false
            allowFileAccessFromFileURLs = false; allowUniversalAccessFromFileURLs = false
            builtInZoomControls = true; displayZoomControls = false
            setSupportMultipleWindows(true); javaScriptCanOpenWindowsAutomatically = false
            mediaPlaybackRequiresUserGesture = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            safeBrowsingEnabled = true
            useWideViewPort = true; loadWithOverviewMode = true
        }
        try {
            profileCookies.setAcceptCookie(true)
            profileCookies.setAcceptThirdPartyCookies(w, mode == Mode.NORMAL)
        } catch (_: Exception) {
            w.destroy(); toast("Профиль недоступен. Вкладка не открыта."); return null
        }
        if (mode != Mode.NORMAL) w.importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS

        w.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                return safeWebUrl(r.url.toString()) == null
            }

            override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
                loader.shouldInterceptRequest(r.url)?.let { return it }
                if (mode != Mode.NORMAL && blocked(r.url.host)) {
                    return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
                }
                return null
            }

            override fun onReceivedSslError(v: WebView?, handler: SslErrorHandler?, error: SslError?) { handler?.cancel() }

            override fun onPageStarted(v: WebView, u: String?, f: Bitmap?) {
                val t = tabOf(v) ?: return
                if (fileTab === t) { fileCb?.onReceiveValue(null); fileCb = null; fileTab = null; fileUrl = null }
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

            // Reject site-created popup windows (including untrusted temporary
            // default-profile WebViews). Explicit long-press links preserve mode.
            override fun onCreateWindow(v: WebView?, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message?) = false

            override fun onShowFileChooser(v: WebView?, cb: ValueCallback<Array<Uri>>?, p: FileChooserParams?): Boolean {
                val src = tabOf(v)
                val url = safeWebUrl(v?.url)
                if (src == null || src !== cur || src.mode != Mode.NORMAL || url == null ||
                    Uri.parse(url).scheme != "https" || filePickerInFlight || cb == null) {
                    cb?.onReceiveValue(null); return true
                }
                val intent = p?.createIntent() ?: run { cb.onReceiveValue(null); return true }
                fileCb = cb; fileTab = src; fileUrl = url; filePickerInFlight = true
                return try { filePicker.launch(intent); true } catch (e: Exception) {
                    fileCb?.onReceiveValue(null); fileCb = null; fileTab = null; fileUrl = null; filePickerInFlight = false
                    true
                }
            }
            // onPermissionRequest не переопределён: камера, микрофон и геолокация сайтам запрещены
        }

        w.setDownloadListener { url, ua, cd, mime, _ ->
            val src = tabOf(w)
            val actual = safeWebUrl(url)
            val page = safeWebUrl(w.url)
            if (src == null || src !== cur || mode != Mode.NORMAL || actual == null || page == null ||
                Uri.parse(actual).scheme != "https" || Uri.parse(page).scheme != "https" || downloadPrompt || downloadRunning || pendingDownload != null) {
                toast("Загрузка недоступна в этой вкладке")
            } else {
                val file = URLUtil.guessFileName(actual, cd, mime).substringAfterLast('/').substringAfterLast('\\')
                    .replace(Regex("[\\p{Cntrl}<>:\"/\\\\|?*]"), "_").take(120).ifBlank { "download" }
                downloadPrompt = true
                AlertDialog.Builder(this).setTitle("Скачать файл?")
                    .setMessage("${Uri.parse(actual).host} — $file\nВыберите файл назначения. До 256 МБ; только HTTPS, без cookie и переходов на другой сайт.")
                    .setNegativeButton("Отмена", null)
                    .setPositiveButton("Скачать") { _, _ ->
                        if (cur !== src || src.web.url != page || !tabs.contains(src)) return@setPositiveButton
                        try {
                            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                                addCategory(Intent.CATEGORY_OPENABLE)
                                type = mime?.takeIf { it.matches(Regex("^[A-Za-z0-9.+-]+/[A-Za-z0-9.+-]+$")) } ?: "application/octet-stream"
                                putExtra(Intent.EXTRA_TITLE, file)
                            }
                            pendingDownload = DownloadChoice(src.id, page, actual, file)
                            downloadPicker.launch(intent)
                        } catch (_: Exception) { pendingDownload = null; toast("Не удалось начать загрузку") }
                    }.setOnDismissListener { downloadPrompt = false }.show()
            }
        }

        w.setOnLongClickListener { v ->
            val res = (v as WebView).hitTestResult
            val u = res.extra
            if (u != null && (res.type == WebView.HitTestResult.SRC_ANCHOR_TYPE || res.type == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE)) {
                AlertDialog.Builder(this).setItems(arrayOf("Открыть в новой вкладке", "Копировать ссылку")) { _, i ->
                    if (i == 0) {
                        val src = tabOf(v)
                        if (src == null || src !== cur || safeWebUrl(u) == null) return@setItems
                        if (src.mode == Mode.ULTRA && ultraNewEnv()) openTab(Mode.ULTRA, u)
                        else openTab(src.mode, u, src.env)
                    } else (getSystemService(CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText("url", u))
                }.show()
                true
            } else false
        }

        // No JavaScript bridge or injected password capture/fill on web pages.
        return w
    }

    private fun blocked(h: String?) = h != null && TRACKERS.any { h == it || h.endsWith(".$it") }

    private fun wipeProfile(name: String): Boolean {
        if (!name.matches(Regex("^(incog|ultra)_[0-9a-f]{12}$"))) return false
        return try {
            val ps = ProfileStore.getInstance()
            if (!ps.allProfileNames.contains(name)) true else ps.deleteProfile(name)
        } catch (_: Exception) { false }
    }

    private fun wipeIncognito() {
        incogProfile?.let { if (multi && !wipeProfile(it)) toast("Очистка временной среды отложена до следующего запуска") }
        incogProfile = null
    }

    private fun cleanupProfiles() {
        if (!multi) return
        try {
            val failed = ProfileStore.getInstance().allProfileNames.filter { it.startsWith("incog_") }.count { !wipeProfile(it) }
            if (failed > 0) toast("Не удалось очистить несколько старых временных сред")
            // AndroidX refuses to delete a profile loaded in this process.
            // Retry only previously user-confirmed Ultra removals before any tabs load.
            if (envsWritable && cleanupWritable) {
                val done = pendingUltraCleanup.filter { id -> envs.any { it.id == id } && wipeProfile("ultra_" + id) }.toSet()
                if (done.isNotEmpty()) {
                    val remaining=pendingUltraCleanup-done
                    if (saveEnvs(envs.filter { it.id !in done }, pending=remaining)) {
                        pendingUltraCleanup.removeAll(done)
                        envs.removeAll { it.id in done }
                        done.forEach { envRecords.remove(it) }
                    } else toast("Данные сайтов очищены, но изменение списка сред не подтверждено")
                }
            }
        } catch (_: Exception) { toast("Проверка временных сред недоступна") }
    }

    /* ============================ среды Ultra ============================ */

    private fun readPreference(key: String): String? = try { prefs.getString(key, "[]") } catch (_: Exception) { null }

    private fun loadEnvs() {
        val parsed=LegacyState.envs(readPreference("envs"))
        envsWritable=parsed.complete
        envs.clear();envRecords.clear()
        parsed.entries.forEach { r -> envs.add(Env(r.id,r.name,r.color));envRecords[r.id]=r.original }
    }

    private fun saveEnvs(next: List<Env>, sequence: Int? = null, pending: Set<String>? = null): Boolean {
        if (!envsWritable || next.size>1000 || (pending != null && !cleanupWritable)) return false
        return try {
            val a=JSONArray()
            next.forEach { e -> a.put(JSONObject(envRecords[e.id]?.toString() ?: "{}").put("id",e.id).put("name",e.name).put("color",e.color)) }
            val edit=prefs.edit().putString("envs",a.toString())
            if(sequence!=null)edit.putInt("envSeq",sequence)
            if(pending!=null)edit.putStringSet("pendingUltraCleanup",pending)
            if(edit.commit())true else {envsWritable=false;cleanupWritable=false;false}
        } catch (_: Exception) {envsWritable=false;cleanupWritable=false;false}
    }

    private fun newEnv(): Env? {
        if (!envsWritable || !cleanupWritable || envs.size>=1000) {toast("Создание среды недоступно: существующие данные не изменены");return null}
        val oldMax=envs.mapNotNull { Regex("(\\d+)$").find(it.name)?.value?.toIntOrNull() }.filter { it>=0&&it<Int.MAX_VALUE }.maxOrNull() ?: 0
        val seqNo=try {prefs.getInt("envSeq",0)} catch (_:Exception){-1}
        if(seqNo<0||seqNo==Int.MAX_VALUE){toast("Не удалось проверить счётчик сред");return null}
        val e=Env(UUID.randomUUID().toString().replace("-", "").take(12),"Среда ${oldMax+1}",ENV_COLORS[seqNo%ENV_COLORS.size])
        if(envs.any{it.id==e.id}||!saveEnvs(envs+e,sequence=seqNo+1)){toast("Не удалось сохранить среду");return null}
        envs.add(e);return e
    }

    private fun envsDialog() {
        val b = AlertDialog.Builder(this).setTitle("Среды Ultra")
            .setPositiveButton("Новая среда") { _, _ -> openTab(Mode.ULTRA) }
            .setNegativeButton("Закрыть", null)
        if (envs.isEmpty()) b.setMessage("Пока нет сред. Каждая среда хранит свои входы и данные отдельно. Закрытие вкладки не удаляет среду.")
        else {
            val labels = envs.map { e -> val n = tabs.count { it.env?.id == e.id }; "● ${e.name}" + if (e.id in pendingUltraCleanup) " (ожидает очистки)" else if (n > 0) "  (открыта: $n)" else "" }.toTypedArray()
            b.setItems(labels) { _, i -> envActions(envs[i]) }
        }
        b.show()
    }

    private fun envActions(e: Env) {
        AlertDialog.Builder(this).setTitle(e.name).setItems(arrayOf("Открыть", "Переименовать", "Удалить полностью")) { _, i ->
            when (i) {
                0 -> tabs.firstOrNull { it.env?.id == e.id }?.let { select(it) } ?: openTab(Mode.ULTRA, null, e)
                1 -> askText("Название среды", e.name) { if (it.isNotBlank()) {
                    val next=Env(e.id,it.trim().take(40),e.color)
                    if(saveEnvs(envs.map { item -> if(item===e) next else item })){e.name=next.name;refreshChrome()}
                    else toast("Не удалось сохранить имя среды")
                } }
                2 -> AlertDialog.Builder(this).setTitle("Удалить «${e.name}»?")
                    .setMessage("Будут очищены cookie, входы и данные сайтов этой среды. Сохранённые пароли останутся. Если среда уже загружена, очистка произойдёт при следующем запуске.")
                    .setPositiveButton("Удалить") { _, _ ->
                        if(!envsWritable||!cleanupWritable||envs.none{it===e}){toast("Изменение среды недоступно");return@setPositiveButton}
                        // Persist the exact explicit request before removal. A failed commit leaves its disk state unconfirmed; never start the current-process clear in that case.
                        val queued=pendingUltraCleanup+e.id
                        if(!saveEnvs(envs,pending=queued)){toast("Не удалось подтвердить сохранение запроса. Очистка сейчас не запущена; проверьте после перезапуска.");return@setPositiveButton}
                        pendingUltraCleanup.add(e.id)
                        tabs.filter { it.env?.id == e.id }.forEach { closeTab(it) }
                        if (wipeProfile("ultra_" + e.id)) {
                            if(saveEnvs(envs.filter{it!==e},pending=pendingUltraCleanup-e.id)){
                                envs.remove(e);envRecords.remove(e.id);pendingUltraCleanup.remove(e.id);toast("Данные среды очищены")
                            } else toast("Данные сайтов очищены, но удаление среды не сохранено")
                        } else toast("Очистка этой среды будет повторена при следующем запуске")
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

    private fun saveSession(replace: Boolean = false): Boolean {
        if(!sessionWritable&&!replace)return false
        val a = JSONArray()
        var active = 0
        var n = 0
        for (t in tabs) {
            if (t.mode == Mode.INCOGNITO) continue
            if (t === cur) active = n
            val u=if(isStart(t.url)) "" else safeWebUrl(t.url).orEmpty()
            a.put(JSONObject().put("m", t.mode.name).put("e", t.env?.id ?: "").put("u", u))
            n++
        }
        val edit=prefs.edit().putString("session",a.toString()).putInt("sessionActive",active)
        return try {
            if(replace){val ok=edit.commit();sessionWritable=ok;ok}else{edit.apply();true}
        } catch(_:Exception){sessionWritable=false;false}
    }

    private fun restoreSession() {
        val selected=try{prefs.getInt("sessionActive",0)}catch(_:Exception){-1}
        val snapshot=LegacyState.session(readPreference("session"),envs.map{it.id}.toSet(),selected,::safeWebUrl)
        val opened=mutableListOf<Pair<Int,Tab>>()
        sessionWritable=snapshot.complete
        for(it in snapshot.entries){
            val mode=if(it.mode=="ULTRA")Mode.ULTRA else Mode.NORMAL
            val env=envs.firstOrNull{e->e.id==it.env}
            val tab=openTab(mode,it.url,env,activate=false)
            if(tab!=null)opened.add(it.source to tab)else sessionWritable=false
        }
        if(opened.isEmpty())openTab(Mode.NORMAL)
        else select((opened.firstOrNull{it.first==selected}?:opened.first()).second)
        if(!sessionWritable)toast("Исходный список вкладок сохранён. Заменить его можно в настройках.")
    }

    private fun readHistory(): LegacyState.Result<JSONObject> {
        val parsed=LegacyState.history(readPreference("history"),::safeWebUrl)
        if(!parsed.complete)historyWritable=false
        return parsed
    }

    private fun addHistory(t: Tab) {
        if(!historyWritable||safeWebUrl(t.url)==null)return
        val parsed=readHistory()
        if(!historyWritable)return
        val items=parsed.entries
        if(items.lastOrNull()?.optString("u")==t.url)return
        val out=JSONArray()
        items.takeLast(199).forEach{out.put(it)}
        out.put(JSONObject().put("t",t.title.ifEmpty{t.url}.take(8192)).put("u",t.url))
        try{prefs.edit().putString("history",out.toString()).apply()}catch(_:Exception){historyWritable=false}
    }

    private fun historyDialog() {
        val items=readHistory().entries.asReversed()
        val b=AlertDialog.Builder(this).setTitle("История (обычный режим)")
            .setNegativeButton("Закрыть",null)
            .setNeutralButton("Очистить") { _, _ ->
                AlertDialog.Builder(this).setTitle("Очистить историю?")
                    .setMessage("Сохранённая история будет удалена; данные сайтов не изменятся.")
                    .setNegativeButton("Отмена",null).setPositiveButton("Очистить") { _, _ ->
                        val ok=try{prefs.edit().remove("history").commit()}catch(_:Exception){false}
                        historyWritable=ok;toast(if(ok)"История очищена"else"Не удалось подтвердить очистку истории")
                    }.show()
            }
        if(!historyWritable)b.setMessage("Исходная история сохранена. Автоматическая запись отключена до явного удаления истории.")
        else if(items.isEmpty())b.setMessage("Пока пусто. В режимах Инкогнито и Ultra история не ведётся.")
        else b.setItems(items.map{it.getString("t")}.toTypedArray()){_,i->
            val u=safeWebUrl(items[i].getString("u"))?:return@setItems
            if(cur?.mode==Mode.NORMAL)cur?.web?.loadUrl(u)else openTab(Mode.NORMAL,u)
        }
        b.show()
    }

    private fun settingsDialog() {
        val eng = ENGINES.getValue(engineKey()).first
        val envOn = ultraNewEnv()
        val options=mutableListOf("Поиск: $eng","Ссылки из Ultra в новой среде: ${if (envOn) "да" else "нет"}","TimurBrowser 0.1.0")
        if(!sessionWritable)options.add("Сохранить текущие вкладки вместо старых")
        AlertDialog.Builder(this).setTitle("Настройки").setItems(options.toTypedArray()) { _, i ->
            when (i) {
                0 -> {
                    val keys = ENGINES.keys.toList()
                    AlertDialog.Builder(this).setTitle("Поисковая система")
                        .setSingleChoiceItems(ENGINES.values.map { it.first }.toTypedArray(), keys.indexOf(engineKey())) { d, k ->
                            prefs.edit().putString("engine", keys[k]).apply(); cur?.let{if(isStart(it.url))it.web.loadUrl(startUrl(it.mode))}; d.dismiss()
                        }.show()
                }
                1 -> {
                    prefs.edit().putBoolean("ultraNewEnv", !envOn).apply()
                    toast(if (!envOn) "Ссылки из Ultra откроются в новой среде" else "Выбранные ссылки из Ultra откроются в той же среде")
                }
                3 -> AlertDialog.Builder(this).setTitle("Заменить старую сессию?")
                    .setMessage("Текущие вкладки заменят старый список. Данные сайтов, история и пароли не очищаются.")
                    .setNegativeButton("Отмена",null).setPositiveButton("Заменить") { _, _ ->
                        toast(if(saveSession(replace=true))"Текущая сессия сохранена"else"Не удалось сохранить сессию")
                    }.show()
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

    private fun unlocked() = activityActive && SystemClock.elapsedRealtime() < unlockedUntil

    private fun closeVaultDialog() {
        handler.removeCallbacks(vaultExpiry)
        val dialog=vaultDialog;vaultDialog=null;dialog?.dismiss()
        vaultVisible=false;updateSecure()
    }

    private fun showVaultDialog(dialog: AlertDialog) {
        if(!unlocked()||isFinishing||isDestroyed){closeVaultDialog();return}
        handler.removeCallbacks(vaultExpiry)
        vaultDialog=dialog;vaultVisible=true;updateSecure()
        dialog.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        dialog.setOnShowListener { dialog.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE) }
        dialog.setOnDismissListener { if(vaultDialog===dialog){vaultDialog=null;vaultVisible=false;handler.removeCallbacks(vaultExpiry);updateSecure()} }
        try{dialog.show();handler.postDelayed(vaultExpiry,maxOf(0L,unlockedUntil-SystemClock.elapsedRealtime()))}
        catch(_:Exception){closeVaultDialog()}
    }

    private fun auth(reason: String, ok: () -> Unit) {
        if(!activityActive||isFinishing||isDestroyed)return
        if (unlocked()) { ok(); return }
        val types = BiometricManager.Authenticators.BIOMETRIC_WEAK or BiometricManager.Authenticators.DEVICE_CREDENTIAL
        if (BiometricManager.from(this).canAuthenticate(types) != BiometricManager.BIOMETRIC_SUCCESS) {
            toast("Включите блокировку экрана (PIN, отпечаток или лицо), чтобы пользоваться паролями")
            return
        }
        val prompt = BiometricPrompt(this, ContextCompat.getMainExecutor(this), object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                if(!activityActive||isFinishing||isDestroyed)return
                unlockedUntil = SystemClock.elapsedRealtime() + 5 * 60 * 1000
                ok()
            }
        })
        prompt.authenticate(
            BiometricPrompt.PromptInfo.Builder().setTitle("TimurBrowser").setSubtitle(reason).setAllowedAuthenticators(types).build()
        )
    }

    private fun creds(): JSONArray? = try { LegacyState.credentials(vault?.getString("e", "[]")) } catch (_:Exception){null}

    private fun hostOf(o: String) = Uri.parse(o).host ?: o

    private fun removeCred(id: String): Boolean {
        if(!unlocked())return false
        val a=creds()?:return false
        val out=JSONArray();var found=false
        for(i in 0 until a.length())if(a.getJSONObject(i).getString("id")!=id)out.put(a.get(i))else found=true
        return found && (try {vault?.edit()?.putString("e",out.toString())?.commit()==true}catch(_:Exception){false})
    }

    private fun passwordsDialog() {
        if (vault == null) { toast("Защищённое хранилище недоступно на этом устройстве"); return }
        auth("Открыть существующие записи") {
            val a = creds() ?: run {toast("Не удалось проверить сохранённые записи; они не изменены");return@auth}
            val items = (0 until a.length()).map { a.getJSONObject(it) }
            val b = AlertDialog.Builder(this).setTitle("Сохранённые пароли (автозаполнение выключено)").setNegativeButton("Закрыть", null)

            if (items.isEmpty()) b.setMessage("Сохранённых паролей нет. Автосохранение и автозаполнение временно отключены.")
            else b.setItems(items.map { "${hostOf(it.getString("o"))} — ${it.getString("u").ifEmpty { "без имени" }}" }.toTypedArray()) { _, i ->
                val x = items[i]
                // The list dialog dismisses before this child opens, so
                // reassert protection in onShow, and keep it through reveal.
                val choice = AlertDialog.Builder(this).setTitle(hostOf(x.getString("o"))).setItems(arrayOf("Показать пароль", "Удалить")) { _, k ->
                    val child = if (k == 0) AlertDialog.Builder(this).setTitle(x.getString("u"))
                        .setMessage(x.getString("p")).setPositiveButton("Закрыть", null)
                    else AlertDialog.Builder(this).setTitle("Удалить сохранённую запись?")
                        .setNegativeButton("Отмена", null).setPositiveButton("Удалить") { _, _ ->
                            toast(if(removeCred(x.getString("id")))"Удалено"else"Не удалось подтвердить удаление")
                        }
                    showVaultDialog(child.create())
                }.create()
                showVaultDialog(choice)

            }
            showVaultDialog(b.create())
        }
    }
}
