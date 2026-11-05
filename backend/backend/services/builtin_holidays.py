"""内置节假日数据。

2026、2027 年官方放假安排已经确定，后端优先使用这里的同年度数据，
不再依赖 holiday-cn 上游更新或本机网络；缓存未命中时写入 SQLite。
其他年份仍从 holiday-cn 获取。

数据来源：
- 2026：国务院办公厅《关于2026年部分节假日安排的通知》
  https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm
- 2027：国务院办公厅《关于2027年部分节假日安排的通知》
  （国办发明电〔2026〕10号，2026-11-05）
  https://www.gov.cn/zhengce/content/202611/content_7085101.htm
"""

HolidayMap = dict[str, dict[str, str | bool]]

BUILTIN_HOLIDAYS: dict[int, HolidayMap] = {
    2026: {
        "01-01": {"name": "元旦", "isOffDay": True},
        "01-02": {"name": "元旦", "isOffDay": True},
        "01-03": {"name": "元旦", "isOffDay": True},
        "01-04": {"name": "元旦", "isOffDay": False},
        "02-14": {"name": "春节", "isOffDay": False},
        "02-15": {"name": "春节", "isOffDay": True},
        "02-16": {"name": "春节", "isOffDay": True},
        "02-17": {"name": "春节", "isOffDay": True},
        "02-18": {"name": "春节", "isOffDay": True},
        "02-19": {"name": "春节", "isOffDay": True},
        "02-20": {"name": "春节", "isOffDay": True},
        "02-21": {"name": "春节", "isOffDay": True},
        "02-22": {"name": "春节", "isOffDay": True},
        "02-23": {"name": "春节", "isOffDay": True},
        "02-28": {"name": "春节", "isOffDay": False},
        "04-04": {"name": "清明节", "isOffDay": True},
        "04-05": {"name": "清明节", "isOffDay": True},
        "04-06": {"name": "清明节", "isOffDay": True},
        "05-01": {"name": "劳动节", "isOffDay": True},
        "05-02": {"name": "劳动节", "isOffDay": True},
        "05-03": {"name": "劳动节", "isOffDay": True},
        "05-04": {"name": "劳动节", "isOffDay": True},
        "05-05": {"name": "劳动节", "isOffDay": True},
        "05-09": {"name": "劳动节", "isOffDay": False},
        "06-19": {"name": "端午节", "isOffDay": True},
        "06-20": {"name": "端午节", "isOffDay": True},
        "06-21": {"name": "端午节", "isOffDay": True},
        "09-20": {"name": "国庆节", "isOffDay": False},
        "09-25": {"name": "中秋节", "isOffDay": True},
        "09-26": {"name": "中秋节", "isOffDay": True},
        "09-27": {"name": "中秋节", "isOffDay": True},
        "10-01": {"name": "国庆节", "isOffDay": True},
        "10-02": {"name": "国庆节", "isOffDay": True},
        "10-03": {"name": "国庆节", "isOffDay": True},
        "10-04": {"name": "国庆节", "isOffDay": True},
        "10-05": {"name": "国庆节", "isOffDay": True},
        "10-06": {"name": "国庆节", "isOffDay": True},
        "10-07": {"name": "国庆节", "isOffDay": True},
        "10-10": {"name": "国庆节", "isOffDay": False},
    },
    2027: {
        "01-01": {"name": "元旦", "isOffDay": True},
        "01-02": {"name": "元旦", "isOffDay": True},
        "01-03": {"name": "元旦", "isOffDay": True},
        "01-31": {"name": "春节", "isOffDay": False},
        "02-05": {"name": "春节", "isOffDay": True},
        "02-06": {"name": "春节", "isOffDay": True},
        "02-07": {"name": "春节", "isOffDay": True},
        "02-08": {"name": "春节", "isOffDay": True},
        "02-09": {"name": "春节", "isOffDay": True},
        "02-10": {"name": "春节", "isOffDay": True},
        "02-11": {"name": "春节", "isOffDay": True},
        "02-12": {"name": "春节", "isOffDay": True},
        "02-13": {"name": "春节", "isOffDay": True},
        "02-14": {"name": "春节", "isOffDay": False},
        "04-03": {"name": "清明节", "isOffDay": True},
        "04-04": {"name": "清明节", "isOffDay": True},
        "04-05": {"name": "清明节", "isOffDay": True},
        "05-01": {"name": "劳动节", "isOffDay": True},
        "05-02": {"name": "劳动节", "isOffDay": True},
        "05-03": {"name": "劳动节", "isOffDay": True},
        "05-04": {"name": "劳动节", "isOffDay": True},
        "05-05": {"name": "劳动节", "isOffDay": True},
        "05-08": {"name": "劳动节", "isOffDay": False},
        "06-09": {"name": "端午节", "isOffDay": True},
        "09-15": {"name": "中秋节", "isOffDay": True},
        "09-26": {"name": "国庆节", "isOffDay": False},
        "10-01": {"name": "国庆节", "isOffDay": True},
        "10-02": {"name": "国庆节", "isOffDay": True},
        "10-03": {"name": "国庆节", "isOffDay": True},
        "10-04": {"name": "国庆节", "isOffDay": True},
        "10-05": {"name": "国庆节", "isOffDay": True},
        "10-06": {"name": "国庆节", "isOffDay": True},
        "10-07": {"name": "国庆节", "isOffDay": True},
        "10-09": {"name": "国庆节", "isOffDay": False},
    },
}
