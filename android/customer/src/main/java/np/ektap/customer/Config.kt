package np.ektap.customer

object Config {
    // TODO: these three are placeholders. Fill in this project's own server and Supabase
    // project before building the app. They are separate from those of rusil-version.

    /** The hosted EkTap server. */
    const val API_URL = "https://ektap.invalid/api/"

    /** Where Google sign-in returns to the app. Supabase must list it under Redirect URLs. */
    const val GOOGLE_REDIRECT = "np.ektap.customer://auth-callback"

    /** Supabase signs passengers in, as on the website. */
    const val SUPABASE_URL = "https://ektap.invalid"

    /** Supabase's publishable key. It is public by design (the website ships it too); never the secret key. */
    const val SUPABASE_PUBLISHABLE_KEY = "sb_publishable_"
}
