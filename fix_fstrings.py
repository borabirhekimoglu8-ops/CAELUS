import re
c = open(r'C:\Users\Lenovo\Desktop\CAELUS-main\.github\workflows\caelus-ci.yml').read()
# Fix f-strings to template literals - more careful replacement
c = re.sub(r'f\"([^\"]*)\"', r'\\1\', c)
# Also fix any remaining f-strings with different patterns
c = re.sub(r"f'([^']*)'", r'\\1\', c)
open(r'C:\Users\Lenovo\Desktop\CAELUS-main\.github\workflows\caelus-ci.yml','w').write(c)
