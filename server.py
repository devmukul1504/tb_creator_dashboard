"""
server.py
=========
Standalone Python Backend (Flask) for Testbook Content Submission.
Supports High-Speed Direct Resumable Uploads to Google Drive.
"""

import os
import sys
import json
import base64
import tempfile
import urllib.request
from datetime import datetime
from flask import Flask, request, jsonify, send_from_directory

import gspread
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow
from google.auth.transport.requests import Request
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload

import re

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
TOKEN_FILE = os.path.join(BASE_DIR, "token.json")
SCOPES = [
    "https://www.googleapis.com/auth/spreadsheets",
    "https://www.googleapis.com/auth/drive"
]

SPREADSHEET_ID = "1x6Y7sO_rGfN6xI1e1f-8T1uQ6F1n3K9V2a8B7d4E5g"
WORKSHEET_NAME = "Submissions"
DRIVE_FOLDER_ID = "1BgCL_B84Vb-Wf-G7G8Z3WuMsivmxxr_C"

app = Flask(__name__, static_folder=".", static_url_path="")


def standardize_duration(val, content_type):
    if content_type in ["Insta Post", "Telegram Post"]:
        return "-"
    if not val or str(val).strip().lower() in ["n/a", "-", ""]:
        return "-"
    val = str(val).strip().lower()
    
    parts = val.split(":")
    if len(parts) == 3:
        try:
            h, m, s = int(parts[0]), int(parts[1]), int(parts[2])
            return f"{h:02d}:{m:02d}:{s:02d}"
        except Exception:
            pass
    elif len(parts) == 2:
        try:
            m, s = int(parts[0]), int(parts[1])
            total_m = m + s // 60
            return f"{total_m // 60:02d}:{total_m % 60:02d}:{s % 60:02d}"
        except Exception:
            pass

    hours, mins, secs = 0, 0, 0
    h_match = re.search(r"(\d+)\s*(?:h|hr|hour|hours)", val)
    if h_match: hours = int(h_match.group(1))
    m_match = re.search(r"(\d+)\s*(?:m|min|mins|minute|minutes)", val)
    if m_match: mins = int(m_match.group(1))
    s_match = re.search(r"(\d+)\s*(?:s|sec|secs|second|seconds)", val)
    if s_match: secs = int(s_match.group(1))

    if hours or mins or secs:
        mins += secs // 60
        secs = secs % 60
        hours += mins // 60
        mins = mins % 60
        return f"{hours:02d}:{mins:02d}:{secs:02d}"

    digits = re.search(r"\d+", val)
    if digits:
        num = int(digits.group(0))
        if num < 60:
            return f"00:00:{num:02d}"
        else:
            m = num // 60
            s = num % 60
            h = m // 60
            return f"{h:02d}:{m % 60:02d}:{s:02d}"

    return val


def normalize_url(url):
    if not url:
        return ""
    clean = str(url).strip().lower()
    clean = re.sub(r"^https?://", "", clean)
    clean = re.sub(r"^www\.", "", clean)
    clean = clean.rstrip("/")
    return clean


def check_link_duplicate_in_sheet(target_link):
    if not target_link:
        return False
    target_norm = normalize_url(target_link)
    if not target_norm:
        return False
    try:
        gc, _ = get_google_services()
        sh = gc.open_by_key(SPREADSHEET_ID)
        try:
            ws = sh.worksheet(WORKSHEET_NAME)
        except Exception:
            ws = sh.get_worksheet(0)
        rows = ws.get_all_values()
        if len(rows) <= 1:
            return False
        headers = rows[0]
        try:
            link_idx = headers.index("Content Link")
        except ValueError:
            return False
        for row in rows[1:]:
            if len(row) > link_idx:
                row_link = row[link_idx]
                if normalize_url(row_link) == target_norm:
                    return True
    except Exception as e:
        print(f"Error checking duplicate link: {e}")
    return False


def get_or_create_month_folder(drive_service, parent_id):
    if not parent_id or parent_id == "YOUR_GOOGLE_DRIVE_FOLDER_ID_HERE":
        return ""
    try:
        now = datetime.now()
        month_name = now.strftime("%Y-%m (%B)")

        query = f"'{parent_id}' in parents and name = '{month_name}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false"
        res = drive_service.files().list(q=query, spaces="drive", fields="files(id, name)").execute()
        files = res.get("files", [])
        if files:
            return files[0].get("id")
        else:
            meta = {
                "name": month_name,
                "mimeType": "application/vnd.google-apps.folder",
                "parents": [parent_id]
            }
            folder = drive_service.files().create(body=meta, fields="id").execute()
            return folder.get("id")
    except Exception as e:
        print(f"Error organizing month folder: {e}")
        return parent_id


def get_credentials():
    creds = None
    if os.path.exists(TOKEN_FILE):
        creds = Credentials.from_authorized_user_file(TOKEN_FILE, SCOPES)
    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            creds.refresh(Request())
        else:
            flow = InstalledAppFlow.from_client_secrets_file(
                os.path.join(BASE_DIR, "oauth_client.json"), SCOPES
            )
            creds = flow.run_local_server(port=0)
        with open(TOKEN_FILE, "w", encoding="utf-8") as token:
            token.write(creds.to_json())
    return creds


def get_google_services():
    creds = get_credentials()
    gc = gspread.authorize(creds)
    drive_service = build("drive", "v3", credentials=creds, cache_discovery=False)
    return gc, drive_service


@app.after_request
def add_cors_headers(response):
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type, Authorization, X-Requested-With"
    return response


@app.route("/")
def index():
    return send_from_directory(".", "index.html")


@app.route("/api/submit", methods=["POST", "OPTIONS"])
def submit():
    if request.method == "OPTIONS":
        return "", 200

    try:
        data = request.get_json(force=True)
        if not data:
            return jsonify({"success": False, "error": "No JSON payload"}), 400

        action = data.get("action")

        # Route: Check Duplicate Link
        if action == "checkDuplicateLink":
            target_link = data.get("link", "").strip()
            is_dup = check_link_duplicate_in_sheet(target_link)
            return jsonify({"success": True, "exists": is_dup})

        # Route 1: Direct Resumable Upload Handshake
        if action == "getUploadSession":
            creds = get_credentials()
            if creds.expired:
                creds.refresh(Request())

            token = creds.token
            file_name = data.get("fileName", "video.mp4")
            file_size = data.get("fileSize", 0)
            mime_type = data.get("mimeType", "application/octet-stream")
            client_origin = data.get("origin") or request.headers.get("Origin") or "http://localhost:5000"

            clean_coupon = re.sub(r"[/\\?%*:|\"<>]", "", data.get("couponCode", "COUPON")).strip().upper() or "COUPON"
            clean_prod = re.sub(r"[/\\?%*:|\"<>]", "", data.get("productType", "Content")).strip()
            clean_type = re.sub(r"[/\\?%*:|\"<>]", "", data.get("contentType", "Video")).strip()
            orig_ext = os.path.splitext(file_name)[1] or ".mp4"
            ts_str = datetime.now().strftime("%y%m%d-%H%M%S")
            generated_name = f"[{clean_coupon}]_[{clean_prod}]_[{clean_type}]_{ts_str}{orig_ext}"

            gc, drive_service = get_google_services()
            target_folder_id = get_or_create_month_folder(drive_service, DRIVE_FOLDER_ID)

            metadata = {"name": generated_name}
            if target_folder_id:
                metadata["parents"] = [target_folder_id]

            url = "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable"
            body_bytes = json.dumps(metadata).encode("utf-8")
            req = urllib.request.Request(url, data=body_bytes, method="POST")
            req.add_header("Authorization", f"Bearer {token}")
            req.add_header("Content-Type", "application/json; charset=UTF-8")
            req.add_header("X-Upload-Content-Type", mime_type)
            req.add_header("X-Upload-Content-Length", str(file_size))
            req.add_header("Origin", client_origin)

            with urllib.request.urlopen(req) as resp:
                session_url = resp.headers.get("Location")

            if not session_url:
                return jsonify({"success": False, "error": "Could not obtain upload session URL"}), 500

            return jsonify({
                "success": True,
                "sessionUrl": session_url,
                "fileName": generated_name
            })

        # Route 2: Final Form Submission
        if action != "saveSubmission":
            return jsonify({"success": False, "error": f"Invalid action: {action}"}), 400

        now = datetime.now()
        timestamp = now.strftime("%Y-%m-%d %H:%M:%S")
        submission_id = "TB-" + now.strftime("%y%m%d-%H%M%S")

        gc, drive_service = get_google_services()

        uploaded_drive_links = []
        drive_file_id = data.get("driveFileId")

        if drive_file_id:
            try:
                drive_service.permissions().create(
                    fileId=drive_file_id,
                    body={"role": "reader", "type": "anyone"}
                ).execute()
            except Exception:
                pass
            uploaded_drive_links.append(f"https://drive.google.com/file/d/{drive_file_id}/view")
        elif data.get("files"):
            files = data.get("files", [])
            for idx, file_obj in enumerate(files, start=1):
                raw_base64 = file_obj.get("base64", "")
                if "," in raw_base64:
                    raw_base64 = raw_base64.split(",")[1]
                file_bytes = base64.b64decode(raw_base64)
                mime_type = file_obj.get("mimeType", "video/mp4")
                with tempfile.NamedTemporaryFile(delete=False) as tmp:
                    tmp.write(file_bytes)
                    tmp_path = tmp.name
                try:
                    media = MediaFileUpload(tmp_path, mimetype=mime_type, resumable=True)
                    uploaded_file = drive_service.files().create(
                        body={"name": file_obj.get("name", "video.mp4")}, media_body=media, fields="id, webViewLink"
                    ).execute()
                    uploaded_drive_links.append(uploaded_file.get("webViewLink", ""))
                finally:
                    if os.path.exists(tmp_path):
                        os.remove(tmp_path)

        # Append row to Google Sheets
        sh = gc.open_by_key(SPREADSHEET_ID)
        try:
            ws = sh.worksheet(WORKSHEET_NAME)
        except Exception:
            ws = sh.get_worksheet(0)

        # Ensure headers include Video / Post Date
        if len(ws.get_all_values()) == 0:
            headers = [
                "Timestamp", "Submission ID", "Coupon Code", "Product Type", "Content Type", "Duration",
                "Video / Post Date", "Content Link", "Uploaded File Link", "Status"
            ]
            ws.append_row(headers)
        else:
            existing_headers = ws.row_values(1)
            has_date_header = any(h in ["Video / Post Date", "Video Date", "Post Date", "Content Date"] for h in existing_headers)
            if not has_date_header:
                try:
                    col_idx = existing_headers.index("Content Link") + 1
                except ValueError:
                    col_idx = 7
                ws.insert_cols([["Video / Post Date"]], col=col_idx)

        # Handle multiple entries if provided
        entries = data.get("entries")
        if not entries or not isinstance(entries, list):
            entries = [{
                "contentType": data.get("contentType", ""),
                "duration": data.get("duration", ""),
                "videoDate": data.get("videoDate", ""),
                "contentLink": data.get("contentLink", ""),
                "links": data.get("links", []),
                "driveFileId": data.get("driveFileId")
            }]

        created_submission_ids = []
        for idx, entry in enumerate(entries, start=1):
            entry_sub_id = f"{submission_id}-{idx}" if len(entries) > 1 else submission_id
            created_submission_ids.append(entry_sub_id)

            entry_drive_file_id = entry.get("driveFileId")
            entry_drive_links = []
            if entry_drive_file_id:
                try:
                    drive_service.permissions().create(
                        fileId=entry_drive_file_id,
                        body={"role": "reader", "type": "anyone"}
                    ).execute()
                except Exception:
                    pass
                entry_drive_links.append(f"https://drive.google.com/file/d/{entry_drive_file_id}/view")
            elif uploaded_drive_links and idx == 1:
                entry_drive_links = uploaded_drive_links

            links = entry.get("links", [])
            content_link = links[0] if len(links) > 0 else entry.get("contentLink", "")

            if content_link and check_link_duplicate_in_sheet(content_link):
                return jsonify({"success": False, "error": f"Already submitted: {content_link}"}), 400

            clean_duration = standardize_duration(entry.get("duration", ""), entry.get("contentType", ""))
            video_date = entry.get("videoDate", "")

            # Prevent Google Sheets auto-converting duration to AM/PM Time with 1899 date
            duration_cell = f"'{clean_duration}" if clean_duration and clean_duration != "-" else (clean_duration or "-")

            row = [
                timestamp,
                entry_sub_id,
                data.get("couponCode", data.get("creatorName", "")).strip().upper(),
                data.get("productType", ""),
                entry.get("contentType", ""),
                duration_cell,
                video_date,
                content_link,
                "\n".join(entry_drive_links),
                "Submitted"
            ]

            ws.append_row(row)

        return jsonify({
            "success": True,
            "data": {
                "submissionId": submission_id,
                "submissionIds": created_submission_ids,
                "driveLinks": uploaded_drive_links
            }
        })

    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500


if __name__ == "__main__":
    print("* Running on http://127.0.0.1:5000/")
    app.run(port=5000, debug=True)

