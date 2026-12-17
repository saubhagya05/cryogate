# Shake Test reader: OpenCV in a container Lambda (build context: backend/)
FROM public.ecr.aws/lambda/python:3.13
RUN pip install --no-cache-dir opencv-python-headless==5.1.0.95 numpy==2.5.5
COPY cryogate/__init__.py ${LAMBDA_TASK_ROOT}/cryogate/__init__.py
COPY cryogate/shake_cv.py ${LAMBDA_TASK_ROOT}/cryogate/shake_cv.py
COPY handlers/__init__.py ${LAMBDA_TASK_ROOT}/handlers/__init__.py
COPY handlers/shake.py ${LAMBDA_TASK_ROOT}/handlers/shake.py
CMD ["handlers.shake.handler"]
