FROM ghcr.io/harry0703/moneyprinterturbo:latest
WORKDIR /MoneyPrinterTurbo
COPY index.html /opt/modrek/index.html
COPY render-start.py /MoneyPrinterTurbo/render-start.py
ENV PYTHONUNBUFFERED=1
CMD ["python3", "/MoneyPrinterTurbo/render-start.py"]
