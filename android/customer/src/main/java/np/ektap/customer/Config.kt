package np.ektap.customer

object Config {
    // This project's own server and Supabase project, the same ones the website at
    // ektap-xi.vercel.app uses. They are separate from those of rusil-version.

    /** The hosted EkTap server. */
    const val API_URL = "https://ektap-xi.vercel.app/api/"

    /** The website on the same server: the app sends passengers there to link a card with a code. */
    val SITE_URL = API_URL.removeSuffix("api/")

    /** Where the website's /wallet/link page sends the passenger back once the card is linked. */
    const val CARD_LINKED_RETURN = "np.ektap.customer://card-linked"

    /** Where Google sign-in returns to the app. Supabase must list it under Redirect URLs. */
    const val GOOGLE_REDIRECT = "np.ektap.customer://auth-callback"

    /** Supabase signs passengers in, as on the website. */
    const val SUPABASE_URL = "https://gajzkeeydbhxodzyratq.supabase.co"

    /** Supabase's publishable key. It is public by design (the website ships it too); never the secret key. */
    const val SUPABASE_PUBLISHABLE_KEY = "sb_publishable_hX8r0XC6UdHkn1UX7Z-BLw_excyOYTx"
}
