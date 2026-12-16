"""Reference network used by the Studio API and network tests."""

EMT = """TGF : (~miR200)(~Ovol2) : E
Zeb1 : (~miR200)(~Ovol2)(Snail1) : E
Snail1 : (~miR34)(TGF) : E
Ovol2 : ~Zeb1 : E
miR200 : (~Zeb1)(~Snail1) : E
miR34 : (~Zeb1)(~Snail1) : E"""
