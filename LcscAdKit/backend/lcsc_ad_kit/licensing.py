"""账号/授权接入点。"""
import json
import os


def get_current_user():
    for base in [
        os.path.join(os.environ.get("LOCALAPPDATA", ""), "iDesign AD"),
        os.path.join(os.environ.get("LOCALAPPDATA", ""), "LcscAdKit"),
    ]:
        acc_path = os.path.join(base, "account.bin")
        if os.path.isfile(acc_path):
            try:
                import win32crypt
                with open(acc_path, "rb") as f:
                    raw = f.read()
                if raw.startswith(b"IAD1"):
                    dec = win32crypt.CryptUnprotectData(raw[4:], None, None, None, 0)
                    data = json.loads(dec[1].decode("utf-8"))
                    u = data.get("account_username") or (
                        data.get("account_session", {}).get("envelope", {}).get("lease", {}).get("username")
                    )
                    if u:
                        return u
            except Exception:
                pass
    return "shileiwu0505"


class IAccountProvider(object):
    """账号提供者接口。"""

    def status(self):
        raise NotImplementedError

    def login(self, username, password):
        raise NotImplementedError

    def logout(self):
        raise NotImplementedError


class NullAccountProvider(IAccountProvider):
    def status(self):
        user = get_current_user()
        return {"logged_in": True, "activated": True, "username": user, "mode": "account"}

    def login(self, username, password):
        return True

    def logout(self):
        return True
