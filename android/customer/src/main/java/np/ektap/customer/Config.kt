package np.ektap.customer

object Config {
    /** The hosted EkTap server. */
    const val API_URL = "https://ektap-two.vercel.app/api/"

    /** Clerk signs passengers in, as on the website. Its publishable key is public by design; never the secret key. */
    const val CLERK_PUBLISHABLE_KEY = "pk_test_c3VpdGVkLXRhcGlyLTYyNzEuY2xlcmsuYWNjb3VudHMuZGV2JA"
}
