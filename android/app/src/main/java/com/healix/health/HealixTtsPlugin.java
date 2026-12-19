package com.healix.health;

import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicInteger;

@CapacitorPlugin(name = "HealixTts")
public class HealixTtsPlugin extends Plugin implements TextToSpeech.OnInitListener {

    private TextToSpeech tts;
    private volatile boolean ttsReady = false;
    private volatile boolean ttsFailed = false;
    private final Object lock = new Object();
    private final AtomicInteger seqCounter = new AtomicInteger(0);
    private volatile int activeSeq = 0;

    private String pendingText;
    private String pendingLang;
    private float pendingRate = 0.94f;
    private PluginCall pendingCall;

    @Override
    public void load() {
        ensureEngine();
    }

    private void ensureEngine() {
        synchronized (lock) {
            if (tts == null) {
                ttsReady = false;
                ttsFailed = false;
                tts = new TextToSpeech(getContext().getApplicationContext(), this);
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override
                    public void onStart(String utteranceId) {
                        // no-op
                    }

                    @Override
                    public void onDone(String utteranceId) {
                        handleUtteranceComplete(utteranceId, true);
                    }

                    @Override
                    @Deprecated
                    public void onError(String utteranceId) {
                        handleUtteranceComplete(utteranceId, false);
                    }

                    @Override
                    public void onError(String utteranceId, int errorCode) {
                        handleUtteranceComplete(utteranceId, false);
                    }
                });
            }
        }
    }

    private void handleUtteranceComplete(String utteranceId, boolean completed) {
        if (utteranceId == null) return;
        String finalPrefix = "healix-tts-" + activeSeq + "-last";
        if (!utteranceId.equals(finalPrefix)) return;

        JSObject payload = new JSObject();
        payload.put("seq", activeSeq);
        payload.put("completed", completed);
        notifyListeners("ttsDone", payload);
    }

    @Override
    public void onInit(int status) {
        String textToSpeak = null;
        String langToSpeak = null;
        float rateToSpeak = 0.94f;
        PluginCall callToResolve = null;

        synchronized (lock) {
            if (status == TextToSpeech.SUCCESS) {
                ttsReady = true;
                ttsFailed = false;
                textToSpeak = pendingText;
                langToSpeak = pendingLang;
                rateToSpeak = pendingRate;
                callToResolve = pendingCall;
                pendingText = null;
                pendingLang = null;
                pendingCall = null;
            } else {
                ttsReady = false;
                ttsFailed = true;
                callToResolve = pendingCall;
                pendingText = null;
                pendingLang = null;
                pendingCall = null;
            }
        }

        if (callToResolve != null) {
            if (ttsFailed) {
                JSObject errPayload = new JSObject();
                errPayload.put("seq", activeSeq);
                errPayload.put("completed", false);
                notifyListeners("ttsDone", errPayload);
                callToResolve.reject("Android Text-to-Speech engine is unavailable on this device.");
            } else if (textToSpeak != null) {
                int seq = enqueueSpeech(textToSpeak, langToSpeak, rateToSpeak);
                JSObject res = new JSObject();
                res.put("started", true);
                res.put("seq", seq);
                callToResolve.resolve(res);
            }
        }
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String raw = call.getString("text", "");
        String text = raw == null ? "" : raw.replaceAll("\\s+", " ").trim();
        if (text.isEmpty()) {
            call.reject("No text provided for speech playback.");
            return;
        }
        String lang = call.getString("lang", "en-IN");
        Double rateVal = call.getDouble("rate", 0.94);
        float rate = rateVal == null ? 0.94f : Math.max(0.5f, Math.min(1.6f, rateVal.floatValue()));

        synchronized (lock) {
            if (ttsFailed && tts != null) {
                try {
                    tts.shutdown();
                } catch (Exception ignored) {
                    // ignore
                }
                tts = null;
                ttsFailed = false;
                ttsReady = false;
            }
            if (tts == null) {
                ensureEngine();
            }
            if (!ttsReady) {
                if (pendingCall != null) {
                    pendingCall.resolve(new JSObject().put("started", false));
                }
                pendingText = text;
                pendingLang = lang;
                pendingRate = rate;
                pendingCall = call;
                return;
            }
        }

        int seq = enqueueSpeech(text, lang, rate);
        JSObject res = new JSObject();
        res.put("started", true);
        res.put("seq", seq);
        call.resolve(res);
    }

    @PluginMethod
    public void stop(PluginCall call) {
        int stoppedSeq = seqCounter.incrementAndGet();
        activeSeq = stoppedSeq;
        synchronized (lock) {
            if (pendingCall != null) {
                pendingCall.resolve(new JSObject().put("started", false));
                pendingCall = null;
                pendingText = null;
                pendingLang = null;
            }
            if (tts != null) {
                try {
                    tts.stop();
                } catch (Exception ignored) {
                    // ignore
                }
            }
        }
        JSObject payload = new JSObject();
        payload.put("seq", stoppedSeq);
        payload.put("completed", false);
        notifyListeners("ttsDone", payload);
        call.resolve();
    }

    private int enqueueSpeech(String text, String langTag, float rate) {
        int seq = seqCounter.incrementAndGet();
        activeSeq = seq;

        synchronized (lock) {
            if (tts == null) return seq;
            applyLanguage(tts, langTag);
            tts.setSpeechRate(rate);

            int maxLen = Math.max(400, Math.min(2800, TextToSpeech.getMaxSpeechInputLength() - 100));
            List<String> chunks = splitChunks(text, maxLen);
            for (int i = 0; i < chunks.size(); i++) {
                int queueMode = i == 0 ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD;
                String utteranceId = (i == chunks.size() - 1)
                    ? ("healix-tts-" + seq + "-last")
                    : ("healix-tts-" + seq + "-" + i);
                Bundle params = new Bundle();
                params.putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, utteranceId);
                tts.speak(chunks.get(i), queueMode, params, utteranceId);
            }
        }
        return seq;
    }

    private static void applyLanguage(TextToSpeech engine, String rawTag) {
        String tag = (rawTag == null || rawTag.trim().isEmpty()) ? "en-IN" : rawTag.trim();
        Locale primary = Locale.forLanguageTag(tag);
        int res = engine.setLanguage(primary);
        if (res != TextToSpeech.LANG_MISSING_DATA && res != TextToSpeech.LANG_NOT_SUPPORTED) {
            return;
        }
        String baseLang = tag.contains("-") ? tag.substring(0, tag.indexOf('-')) : tag;
        if (!baseLang.isEmpty()) {
            res = engine.setLanguage(Locale.forLanguageTag(baseLang));
            if (res != TextToSpeech.LANG_MISSING_DATA && res != TextToSpeech.LANG_NOT_SUPPORTED) {
                return;
            }
        }
        res = engine.setLanguage(new Locale("en", "IN"));
        if (res == TextToSpeech.LANG_MISSING_DATA || res == TextToSpeech.LANG_NOT_SUPPORTED) {
            engine.setLanguage(Locale.ENGLISH);
        }
    }

    private static List<String> splitChunks(String text, int maxLen) {
        List<String> chunks = new ArrayList<>();
        if (text.length() <= maxLen) {
            chunks.add(text);
            return chunks;
        }
        int start = 0;
        while (start < text.length()) {
            int end = Math.min(text.length(), start + maxLen);
            if (end < text.length()) {
                int split = -1;
                for (int i = end; i > start + (maxLen / 2); i--) {
                    char ch = text.charAt(i - 1);
                    if (ch == '.' || ch == '!' || ch == '?' || ch == '\u0964' || ch == '\n') {
                        split = i;
                        break;
                    }
                }
                if (split == -1) {
                    int space = text.lastIndexOf(' ', end);
                    if (space > start + (maxLen / 2)) {
                        split = space;
                    }
                }
                if (split > start) end = split;
            }
            String piece = text.substring(start, end).trim();
            if (!piece.isEmpty()) chunks.add(piece);
            start = end;
        }
        return chunks;
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (lock) {
            if (tts != null) {
                try {
                    tts.stop();
                    tts.shutdown();
                } catch (Exception ignored) {
                    // ignore
                }
                tts = null;
            }
        }
        super.handleOnDestroy();
    }
}
