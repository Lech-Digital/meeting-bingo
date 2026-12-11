package com.adziusmaster.meetingbingo;

import android.app.Activity;
import android.os.Bundle;

import com.google.android.play.core.review.ReviewManager;
import com.google.android.play.core.review.ReviewManagerFactory;

/**
 * Google Play's in-app review for the TWA. The web app opens it with
 * intent://review#Intent;scheme=calledit;package=com.adziusmaster.meetingbingo;end
 * (src/review.ts), only after a finished game and only when src/reviewPolicy.ts allows it.
 * Transparent: the game stays visible underneath. Play alone decides whether its dialog shows
 * (only for a copy installed from Play, and only so often); any failure simply closes this screen.
 */
public class ReviewActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (savedInstanceState != null) {
            // Recreated (rotation, process death): the flow it started is gone.
            finish();
            return;
        }
        try {
            ReviewManager manager = ReviewManagerFactory.create(this);
            manager.requestReviewFlow().addOnCompleteListener(request -> {
                if (!request.isSuccessful() || isFinishing()) {
                    finish();
                    return;
                }
                manager.launchReviewFlow(this, request.getResult())
                        .addOnCompleteListener(done -> finish());
            });
        } catch (RuntimeException e) {
            finish();
        }
    }

    @Override
    public void finish() {
        super.finish();
        overridePendingTransition(0, 0);
    }
}
