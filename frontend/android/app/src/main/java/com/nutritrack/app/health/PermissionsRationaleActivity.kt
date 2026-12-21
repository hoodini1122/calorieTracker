package com.nutritrack.app.health

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import com.nutritrack.app.R

/**
 * Health Connect privacy rationale. Opened by the system from the permission sheet
 * (ACTION_SHOW_PERMISSIONS_RATIONALE, Android 9-13) and from Health Connect's permission usage page
 * (VIEW_PERMISSION_USAGE alias, Android 14+). It shows the same privacy policy as the Play listing;
 * the URL is R.string.health_privacy_policy_url and stays empty until M0 supplies it.
 */
class PermissionsRationaleActivity : Activity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val url = getString(R.string.health_privacy_policy_url).trim()
        val padding = (16 * resources.displayMetrics.density).toInt()

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.START
            setPadding(padding, padding, padding, padding)
        }
        root.addView(TextView(this).apply {
            text = getString(R.string.health_rationale_body)
            textSize = 16f
        })
        if (url.isNotEmpty()) {
            root.addView(Button(this).apply {
                text = getString(R.string.health_privacy_policy_button)
                setOnClickListener {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                }
            })
        }
        setContentView(root)
    }
}
