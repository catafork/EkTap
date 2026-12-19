package np.ektap.customer

object Config {
    /** The hosted EkTap server. */
    const val API_URL = "https://ektap-two.vercel.app/api/"

    /** Where Google sign-in returns to the app. Supabase must list it under Redirect URLs. */
    const val GOOGLE_REDIRECT = "np.ektap.customer://auth-callback"

    /** Supabase signs passengers in, as on the website. */
    const val SUPABASE_URL = "https://nvucvsbamtgeqsjnnczd.supabase.co"

    /** Supabase's publishable key. It is public by design (the website ships it too); never the secret key. */
    const val SUPABASE_PUBLISHABLE_KEY = "sb_publishable_WV95HZR_safjjIqt__q1Xg_AiZGXF-q"
}
